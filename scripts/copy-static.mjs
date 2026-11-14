import { cpSync } from 'node:fs';

cpSync('assets', 'dist/assets', { recursive: true });
cpSync('routes.json', 'dist/routes.json');
