import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const types = {
    '.json': 'application/json',
    '.png': 'image/png',
    '.css': 'text/css'
};

function repoStatic() {
    return {
        name: 'repo-static',
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const url = (req.url || '').split('?')[0];
                let file = null;
                if (url === '/routes.json') file = path.join(root, 'routes.json');
                else if (url.startsWith('/assets/')) file = path.join(root, decodeURIComponent(url));
                if (!file) return next();
                const resolved = path.resolve(file);
                if (!resolved.startsWith(root) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
                    return next();
                }
                const type = types[path.extname(resolved).toLowerCase()];
                if (type) res.setHeader('Content-Type', type);
                fs.createReadStream(resolved).pipe(res);
            });
        }
    };
}

export default defineConfig({
    plugins: [repoStatic()],
    server: {
        port: 5173,
        strictPort: true,
        proxy: {
            '/data': { target: 'http://127.0.0.1:5501', changeOrigin: true },
            '/post': { target: 'http://127.0.0.1:5501', changeOrigin: true }
        }
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true
    }
});
