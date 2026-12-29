export interface PackageManifest {
	dependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
}

export interface NodeGypBuild {
	path: (dir: string) => string;
}

export interface Bindings {
	(options: object): string;
	getRoot: (file: string) => string;
}

export interface NodePreGyp {
	find: (manifest: string) => string;
}
