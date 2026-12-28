export interface PackageManifest {
	dependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
}

export interface NodeGypBuild {
	path: (dir: string) => string;
}
