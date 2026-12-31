import { createHash } from 'node:crypto';
import path from 'node:path';

// addons from an earlier build are in a folder named after a hash, which takes the place of node_modules
export function get_modules_dir(file: string, is_bundled = false) {
	const segments = file.split(path.sep);
	const index = is_bundled ? segments.findLastIndex(segment => /^[0-9a-f]{8}$/.test(segment)) : segments.lastIndexOf('node_modules');
	return segments.slice(0, index + 1).join(path.sep) || path.dirname(file);
}

export function get_asset_path(project_dir: string, modules_dir: string, file: string) {
	const id = path.relative(project_dir, modules_dir).replaceAll(path.sep, '/');
	const hash = createHash('sha256').update(id).digest('hex').slice(0, 8); // prevents different versions of the same package from overwriting each other
	return `${hash}/${path.relative(modules_dir, file).replaceAll(path.sep, '/')}`;
}
