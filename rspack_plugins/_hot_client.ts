/* oxlint-disable no-console */
const prefix = `[HMR ${__webpack_runtime_id__}]`;
const hot = import.meta.webpackHot;
if (!hot) throw new Error(`${prefix} hot module replacement is disabled`);

let latest_hash = __webpack_hash__;

const update = async () => {
	try {
		// another build may finish during an update
		while (latest_hash !== __webpack_hash__) {
			await hot.check();
			const updated = await hot.apply({ onUnaccepted: ({ chain }) => console.log(`${prefix} restart required due to an unaccepted update: ${chain.join(' -> ')}`) });
			console.log(updated?.length ? `${prefix} update applied: ${updated.join(', ')}` : `${prefix} no modules were updated`);
		}
	} catch (error) {
		if (hot.status() !== 'abort') console.warn(`${prefix} restart required due to a failed update:`, error);
		process.send?.('restart');
	}
};

process.on('message', (hash: string) => {
	latest_hash = hash;
	if (hot.status() === 'idle') void update();
});
