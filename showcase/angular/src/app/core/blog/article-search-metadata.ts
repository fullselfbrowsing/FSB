interface ArticleSearchMetadata {
  title: string;
  description: string;
}

export function articleSearchMetadata(path: string): ArticleSearchMetadata {
  switch (path) {
    case '/blog/fsb-is-mit':
      return {
        title: $localize`:@@blog.mit.meta.title:FSB and the MIT license | What you can reuse`,
        description: $localize`:@@blog.mit.meta.description:Learn what FSB's MIT license permits for the Chrome extension, MCP server and showcase, and how to update references to the previous license.`,
      };
    case '/blog/claude-code-real-chrome':
      return {
        title: $localize`:@@blog.claude.meta.title:Connect Claude Code to your Chrome profile with FSB`,
        description: $localize`:@@blog.claude.meta.description:Install the FSB extension, register its MCP server with Claude Code and try a browser task in a Chrome session where you are already signed in.`,
      };
    case '/blog/action-receipts':
      return {
        title: $localize`:@@blog.receipts.meta.title:Browser MCP action receipts and prompt caching | FSB`,
        description: $localize`:@@blog.receipts.meta.description:Gregory Shevchenko compared action receipts with raw HTML in a controlled browser test. See what output stability means for MCP tools and prompt caching.`,
      };
    case '/blog/webwright-real-sessions':
      return {
        title: $localize`:@@blog.webwright.meta.title:Webwright and FSB | Two approaches to browser sessions`,
        description: $localize`:@@blog.webwright.meta.description:Compare Microsoft’s Webwright, which turns browser work into reusable scripts, with FSB, which connects an MCP client to your existing Chrome profile.`,
      };
    case '/blog/why-fsb-runs-in-chrome':
      return {
        title: $localize`:@@blog.chrome.meta.title:Why FSB uses a Chrome extension for browser automation`,
        description: $localize`:@@blog.chrome.meta.description:Explore how FSB uses your existing Chrome session, how that differs from a headless browser or a CDP connection, and why the extension requests its permissions.`,
      };
    case '/blog/grok-bot-benchmark':
      return {
        title: $localize`:@@blog.grok.meta.title:Grok Bot browser benchmark | FSB and screenshot automation`,
        description: $localize`:@@blog.grok.meta.description:Grok Bot compared FSB with its screenshot browser. Read the published summary of overall and category results, selected task results, and caveats.`,
      };
    default:
      throw new Error(`Missing article search metadata for ${path}`);
  }
}
