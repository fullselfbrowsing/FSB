import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WebSocketBridge } from '../bridge.js';
import type { TaskQueue } from '../queue.js';
import { AgentScope } from '../agent-scope.js';
import { sendAgentScopedBridgeMessage } from '../agent-bridge.js';
import { mapFSBError } from '../errors.js';
import { screenshotStore } from '../screenshot-store.js';
import { getToolByName, jsonSchemaToZod } from './schema-bridge.js';
import { isReadOnlyTool } from './annotations.js';
import { isPhoneBrowser } from '../phone/adapt.js';

type ScreenshotMetadata = Record<string, unknown> & {
  warnings?: Array<Record<string, unknown>>;
};

const SCREENSHOT_ERROR_CODES = new Set([
  'INVALID_SCREENSHOT_ARGUMENTS',
  'SCREENSHOT_TARGET_NOT_FOUND',
  // A page that would not run a script the capture needs. Its text says what
  // to do; the general error mapper would go by the browser's words in it.
  'SCREENSHOT_PAGE_NOT_SCRIPTABLE',
  'SCREENSHOT_REGION_OUT_OF_BOUNDS',
  'SCREENSHOT_TOO_LARGE',
  'SCREENSHOT_DEBUGGER_BUSY',
  'SCREENSHOT_CAPTURE_FAILED',
]);

function mapScreenshotError(result: Record<string, unknown>) {
  const code = typeof result.code === 'string'
    ? result.code
    : (typeof result.errorCode === 'string' ? result.errorCode : '');
  if (!SCREENSHOT_ERROR_CODES.has(code)) return mapFSBError(result);
  return {
    content: [{
      type: 'text' as const,
      text: JSON.stringify({
        success: false,
        code,
        error: typeof result.error === 'string' ? result.error : code,
        retryable: result.retryable === true,
      }, null, 2),
    }],
    isError: true,
  };
}

/**
 * A phone's screenshot: `image` and `mimeType`, JPEG or PNG, as the app sends
 * it, or null when the answer carries no image whose bytes are what it says.
 * Read from a phone alone; a browser's answer is read below, in its own shape.
 */
function phoneImage(result: Record<string, unknown>): { data: string; mimeType: 'image/jpeg' | 'image/png' } | null {
  const data = typeof result.image === 'string' ? result.image : '';
  const mimeType = result.mimeType === 'image/jpeg' || result.mimeType === 'image/png' ? result.mimeType : null;
  if (!data || !mimeType) return null;
  const head = Buffer.from(data.slice(0, 16), 'base64');
  const matches = mimeType === 'image/jpeg'
    ? head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
    : head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return matches ? { data, mimeType } : null;
}

function sanitizedMetadata(result: Record<string, unknown>): ScreenshotMetadata {
  const metadata = result.metadata && typeof result.metadata === 'object'
    ? { ...(result.metadata as Record<string, unknown>) }
    : {};
  delete metadata.image_data;
  delete metadata.data;
  return metadata;
}

export function registerScreenshotTools(
  server: McpServer,
  bridge: WebSocketBridge,
  queue: TaskQueue,
  agentScope: AgentScope,
): void {
  const tool = getToolByName('capture_screenshot');
  if (!tool) throw new Error('capture_screenshot is missing from the shared tool registry');

  server.tool(
    tool.name,
    tool.description,
    jsonSchemaToZod(tool.inputSchema),
    async (params: Record<string, unknown>) => {
      if (!bridge.isConnected) {
        return mapFSBError({ success: false, error: 'extension_not_connected' });
      }

      return queue.enqueue(tool.name, async () => {
        const targetTabId = typeof params.tab_id === 'number' ? params.tab_id : null;
        let routedBrowser: string | null = null;
        const result = await sendAgentScopedBridgeMessage(
          bridge,
          agentScope,
          'mcp:capture-screenshot',
          params,
          { timeout: 45_000, targetTabId, readsOnly: isReadOnlyTool(tool.name), onBrowser: (browser) => { routedBrowser = browser; } },
        );
        if (result.success !== true) return mapScreenshotError(result);

        // A phone's answer is read in its own shape. Every other answer is a browser's.
        const fromPhone = isPhoneBrowser(routedBrowser);
        const phoneShot = fromPhone ? phoneImage(result) : null;
        if (fromPhone && !phoneShot) {
          return mapScreenshotError({
            success: false,
            code: 'SCREENSHOT_CAPTURE_FAILED',
            error: 'The phone returned no image payload.',
          });
        }
        const imageData = phoneShot?.data ?? (typeof result.image_data === 'string' ? result.image_data : '');
        const mimeType = phoneShot?.mimeType ?? (result.mime_type === 'image/png' ? 'image/png' : null);
        if (!imageData || !mimeType) {
          return mapScreenshotError({
            success: false,
            code: 'SCREENSHOT_CAPTURE_FAILED',
            error: 'The extension returned no PNG image payload.',
          });
        }

        const writeResult = await screenshotStore.write(imageData);
        const metadata = sanitizedMetadata(result);
        const warnings = Array.isArray(metadata.warnings) ? [...metadata.warnings] : [];
        if (writeResult.warning) warnings.push(writeResult.warning);
        metadata.warnings = warnings;
        metadata.file_path = writeResult.filePath;
        metadata.delivery_status = writeResult.filePath
          ? 'mcp_image_and_file_delivered'
          : 'mcp_image_delivered';

        return {
          content: [
            { type: 'text' as const, text: JSON.stringify(metadata) },
            { type: 'image' as const, data: imageData, mimeType },
          ],
        };
      });
    },
  );
}
