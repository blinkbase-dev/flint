import type { LoaderContext, LoaderDefinitionFunction } from '@rspack/core';

export const raw = true; // passes the source as a buffer, because addons are binary

// oxlint-disable-next-line import/no-default-export
export default function proxy(this: LoaderContext<{ loader: LoaderDefinitionFunction }>, ...args: Parameters<LoaderDefinitionFunction>) {
	return this.getOptions().loader.apply(this, args);
}
