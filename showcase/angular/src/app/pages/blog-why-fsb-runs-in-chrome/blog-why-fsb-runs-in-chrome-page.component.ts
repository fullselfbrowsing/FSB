import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ArticlePage } from '../../core/blog/article-page';
import { CHROME_POST } from './blog-why-fsb-runs-in-chrome.post';
import { BrandMarkComponent } from '../../layout/brand-mark/brand-mark.component';
import DATA from './blog-why-fsb-runs-in-chrome.json';

@Component({
  selector: 'app-blog-why-fsb-runs-in-chrome-page',
  imports: [RouterLink, BrandMarkComponent],
  templateUrl: './blog-why-fsb-runs-in-chrome-page.component.html',
  styleUrl: '../../core/blog/blog-article.scss',
})
export class BlogWhyFsbRunsInChromePageComponent {
  readonly article = new ArticlePage(CHROME_POST, [
    { id: 'bxc-routes', label: $localize`:@@blog.chrome.routes.title:Three ways to give an agent a browser` },
    { id: 'bxc-extension', label: $localize`:@@blog.chrome.extension.title:What the extension buys` },
    { id: 'bxc-permissions', label: $localize`:@@blog.chrome.permissions.title:Every permission, explained` },
    { id: 'bxc-influence', label: $localize`:@@blog.chrome.influence.title:Ideas others built on` },
  ]);
  readonly view = this.article.view;
  readonly data = DATA;

  private readonly purpose = {
    'activeTab': $localize`:@@blog.chrome.permissions.activeTab:Access the active tab when you invoke the extension.`,
    'scripting': $localize`:@@blog.chrome.permissions.scripting:Inject the automation content script into web pages.`,
    'storage': $localize`:@@blog.chrome.permissions.storage:Store settings and memory locally and hold the unlocked vault key in memory.`,
    'unlimitedStorage': $localize`:@@blog.chrome.permissions.unlimitedStorage:Lift the default local storage quota for memory, session logs, and the vault.`,
    'tabs': $localize`:@@blog.chrome.permissions.tabs:List, open, switch, and manage browser tabs.`,
    'windows': $localize`:@@blog.chrome.permissions.windows:Identify and manage browser windows used by automation.`,
    'sidePanel': $localize`:@@blog.chrome.permissions.sidePanel:Render the FSB side panel.`,
    'debugger': $localize`:@@blog.chrome.permissions.debugger:Use the Chrome DevTools Protocol for coordinate input, screenshots, uploads, and recovery from hung pages.`,
    'webNavigation': $localize`:@@blog.chrome.permissions.webNavigation:Observe when navigation starts and finishes so automation waits for the right moment.`,
    'alarms': $localize`:@@blog.chrome.permissions.alarms:Schedule background housekeeping.`,
    'notifications': $localize`:@@blog.chrome.permissions.notifications:Show local Skopeo alerts for contract deadlines.`,
    'clipboardWrite': $localize`:@@blog.chrome.permissions.clipboardWrite:Write copy-to-clipboard results from automation.`,
    'offscreen': $localize`:@@blog.chrome.permissions.offscreen:Host the speech-to-text recorder in a hidden document because service workers cannot capture audio directly.`,
    'nativeMessaging': $localize`:@@blog.chrome.permissions.nativeMessaging:Start the optional local agent service through Chrome’s native messaging host.`,
    'system.memory': $localize`:@@blog.chrome.permissions.system.memory:Read total installed RAM to suggest a limit on concurrent agents.`,
    '<all_urls>': $localize`:@@blog.chrome.permissions.hostAccess:Run web automation on the sites the user visits.`,
  };
  readonly permissions = DATA.permissions.map(id => ({ id, purpose: this.purpose[id as keyof typeof this.purpose] }));

  private readonly dimensions = {
    signins: $localize`:@@blog.chrome.routes.signins:Sign-ins`,
    setup: $localize`:@@blog.chrome.routes.setup:Setup`,
    visibility: $localize`:@@blog.chrome.routes.visibility:Visibility`,
    isolation: $localize`:@@blog.chrome.routes.isolation:Agent isolation`,
  };
  private readonly laneCopy = {
    sandbox: {
      title: $localize`:@@blog.chrome.routes.sandbox:Sandbox or headless`,
      signins: $localize`:@@blog.chrome.routes.sandboxSignins:Fresh by default`,
      setup: $localize`:@@blog.chrome.routes.sandboxSetup:Launch a browser or context`,
      visibility: $localize`:@@blog.chrome.routes.sandboxVisibility:Screenshots, traces, or a headed window`,
      isolation: $localize`:@@blog.chrome.routes.sandboxIsolation:Separate browser contexts`,
    },
    cdp: {
      title: $localize`:@@blog.chrome.routes.cdp:CDP attach`,
      signins: $localize`:@@blog.chrome.routes.cdpSignins:Sessions in the debug profile`,
      setup: $localize`:@@blog.chrome.routes.cdpSetup:Start Chrome with remote debugging enabled`,
      visibility: $localize`:@@blog.chrome.routes.cdpVisibility:Debug browser window or client logs`,
      isolation: $localize`:@@blog.chrome.routes.cdpIsolation:Client manages contexts or tabs`,
    },
    extension: {
      title: $localize`:@@blog.chrome.routes.extension:FSB extension`,
      signins: $localize`:@@blog.chrome.routes.extensionSignins:Existing Chrome sign-ins`,
      setup: $localize`:@@blog.chrome.routes.extensionSetup:Add the extension to your profile`,
      visibility: $localize`:@@blog.chrome.routes.extensionVisibility:On-page client badge`,
      isolation: $localize`:@@blog.chrome.routes.extensionIsolation:Tabs scoped per agent`,
    },
  };
  readonly lanes = DATA.lanes.map(id => {
    const lane = this.laneCopy[id as keyof typeof this.laneCopy];
    return {
      id,
      title: lane.title,
      rows: DATA.dimensions.map(key => {
        const dimension = key as keyof typeof this.dimensions;
        return { label: this.dimensions[dimension], value: lane[dimension] };
      }),
    };
  });

  private readonly flowLabels = {
    client: $localize`:@@blog.chrome.extension.client:MCP client`,
    server: 'fsb-mcp-server',
    extension: $localize`:@@blog.chrome.extension.extension:FSB extension`,
    page: $localize`:@@blog.chrome.extension.page:Active web page`,
  };
  readonly flow = DATA.flow.map(id => ({ id, label: this.flowLabels[id as keyof typeof this.flowLabels] }));
}
