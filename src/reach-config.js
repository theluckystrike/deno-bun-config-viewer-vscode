'use strict';
module.exports = {
  prefix: 'zovoDenobun',
  triesKey: 'zovoDenobun.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditDenoBun', title: 'Audit Deno & Bun configs', command: 'zovoDenobun.auditDenoBun' },
    { id: 'diffDenoBunConfigs', title: 'Compare two Deno/Bun configs', command: 'zovoDenobun.diffDenoBunConfigs' },
    { id: 'exportDenoBunInventory', title: 'Export Deno/Bun inventory', command: 'zovoDenobun.exportDenoBunInventory' },
  ],
};
