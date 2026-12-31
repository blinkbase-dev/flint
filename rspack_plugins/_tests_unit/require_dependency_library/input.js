/* oxlint-disable import/no-unassigned-import, unicorn/prefer-module */
require('@dummy/addon/dummy.node');
require.resolve('@dummy/library/libdummy.so.42');
export const url = new URL('@dummy/library/libdummy.so.42', import.meta.url);
