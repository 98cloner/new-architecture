import type {SystemTint} from './ios/tokens';

export type Workflow = {id: string; name: string; summary: string; tint: SystemTint; icon: 'sync' | 'mail' | 'deploy' | 'backup' | 'report' | 'alert';
  enabled: boolean; schedule: string; last: string; steps: string[]; timeout: number};

export const WORKFLOWS: Workflow[] = [
  {id: 'deploy', name: 'Ship to Production', summary: 'Build, test and deploy on merge', tint: 'blue', icon: 'deploy', enabled: true, schedule: 'On merge', last: '4 min ago', timeout: 0.45,
    steps: ['Checkout main', 'Install dependencies', 'Run 1,284 tests', 'Build bundle', 'Deploy to edge']},
  {id: 'backup', name: 'Nightly Backup', summary: 'Snapshot databases to cold storage', tint: 'indigo', icon: 'backup', enabled: true, schedule: 'Every day, 02:00', last: '8 h ago', timeout: 0.7,
    steps: ['Freeze writes', 'Snapshot volumes', 'Encrypt archive', 'Upload to cold storage']},
  {id: 'digest', name: 'Weekly Digest', summary: 'Email the team a summary of activity', tint: 'orange', icon: 'mail', enabled: false, schedule: 'Mondays, 09:00', last: '6 days ago', timeout: 0.25,
    steps: ['Collect activity', 'Render template', 'Send to 24 recipients']},
  {id: 'sync', name: 'Customer Sync', summary: 'Mirror CRM contacts into the warehouse', tint: 'green', icon: 'sync', enabled: true, schedule: 'Every hour', last: '21 min ago', timeout: 0.35,
    steps: ['Fetch CRM delta', 'Deduplicate', 'Upsert to warehouse']},
  {id: 'report', name: 'Revenue Report', summary: 'Generate the finance PDF pack', tint: 'purple', icon: 'report', enabled: false, schedule: 'First of month', last: '12 days ago', timeout: 0.55,
    steps: ['Query ledger', 'Render charts', 'Export PDF', 'Share with finance']},
  {id: 'alert', name: 'Incident Pager', summary: 'Escalate failing health checks', tint: 'red', icon: 'alert', enabled: true, schedule: 'Continuous', last: '2 min ago', timeout: 0.15,
    steps: ['Probe 18 endpoints', 'Confirm failure', 'Page on-call']},
];

export type Run = {id: string; workflow: string; status: 'Succeeded' | 'Running' | 'Failed'; when: string; duration: string; log: string};
export const RUNS: Run[] = [
  {id: 'r1', workflow: 'Ship to Production', status: 'Succeeded', when: '4 min ago', duration: '3m 12s',
    log: 'Checked out main at 9f3c2a1. Installed 412 packages in 18 seconds. All 1,284 tests passed. Bundle built at 184 kB and deployed to 31 edge locations without errors.'},
  {id: 'r2', workflow: 'Customer Sync', status: 'Running', when: 'Now', duration: '0m 41s',
    log: 'Fetched 2,918 changed contacts from the CRM. Deduplicating against the warehouse and preparing the upsert batch.'},
  {id: 'r3', workflow: 'Incident Pager', status: 'Failed', when: '2 min ago', duration: '0m 09s',
    log: 'Probe of api-eu-west-2 timed out after 5 seconds. Retried twice, then escalated to the on-call engineer.'},
  {id: 'r4', workflow: 'Nightly Backup', status: 'Succeeded', when: '8 h ago', duration: '14m 03s',
    log: 'Frozen writes for 22 seconds. Snapshot of 6 volumes encrypted with AES-256 and uploaded to cold storage.'},
];

export type AppItem = {id: string; name: string; category: 'Installed' | 'Updates' | 'Store'; tint: SystemTint; glyph: string; blurb: string; size: string; version: string};
export const APPS: AppItem[] = [
  {id: 'pulse', name: 'Pulse', category: 'Installed', tint: 'red', glyph: 'heart', blurb: 'Realtime service health with glanceable status for every region.', size: '48 MB', version: '4.2'},
  {id: 'flow', name: 'Flow', category: 'Installed', tint: 'blue', glyph: 'flow', blurb: 'Design automations visually and ship them in one tap.', size: '92 MB', version: '2.9'},
  {id: 'atlas', name: 'Atlas', category: 'Installed', tint: 'green', glyph: 'leaf', blurb: 'Map your infrastructure and trace dependencies end to end.', size: '131 MB', version: '1.7'},
  {id: 'notes', name: 'Journal', category: 'Installed', tint: 'yellow', glyph: 'compose', blurb: 'Runbooks and incident notes that stay in sync across devices.', size: '36 MB', version: '3.1'},
  {id: 'vault', name: 'Vault', category: 'Installed', tint: 'indigo', glyph: 'lock', blurb: 'Secrets, tokens and certificates, protected by the Secure Enclave.', size: '58 MB', version: '5.0'},
  {id: 'calendar', name: 'Cadence', category: 'Installed', tint: 'orange', glyph: 'calendar', blurb: 'Schedule releases and on-call rotations in a single timeline.', size: '41 MB', version: '2.2'},
  {id: 'lens', name: 'Lens', category: 'Updates', tint: 'cyan', glyph: 'camera', blurb: 'Capture whiteboards and turn sketches into tracked tasks.', size: '77 MB', version: '6.4'},
  {id: 'drop', name: 'Drop', category: 'Updates', tint: 'teal', glyph: 'drop', blurb: 'Send build artifacts to anyone with a link that expires.', size: '29 MB', version: '1.3'},
  {id: 'bag', name: 'Market', category: 'Updates', tint: 'pink', glyph: 'bag', blurb: 'Browse and install integrations built by the community.', size: '64 MB', version: '8.1'},
  {id: 'link', name: 'Bridge', category: 'Store', tint: 'purple', glyph: 'link', blurb: 'Connect any two services with a webhook in seconds.', size: '22 MB', version: '1.0'},
  {id: 'sun', name: 'Daylight', category: 'Store', tint: 'mint', glyph: 'sun', blurb: 'Follow-the-sun handoffs for globally distributed teams.', size: '52 MB', version: '2.0'},
  {id: 'folder', name: 'Archive', category: 'Store', tint: 'brown', glyph: 'folder', blurb: 'Long-term storage for logs, builds and audit trails.', size: '87 MB', version: '3.6'},
];
