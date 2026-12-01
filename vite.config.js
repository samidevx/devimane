import { defineConfig } from 'vite';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Read key=value pairs from .env.local without extra dependencies. */
function readEnvLocal() {
  const envPath = path.resolve(__dirname, '.env.local');
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    vars[key] = val;
  }
  return vars;
}

export default defineConfig({
  base: '/',
  build: {
    outDir: 'dist',
  },
  plugins: [
    {
      name: 'save-products-api',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.method === 'GET' && req.url.split('?')[0] === '/api/imagekit-auth') {
            const envVars = readEnvLocal();
            const privateKey = process.env.IMAGEKIT_PRIVATE_KEY || envVars.IMAGEKIT_PRIVATE_KEY;
            const publicKey = process.env.IMAGEKIT_PUBLIC_KEY || envVars.IMAGEKIT_PUBLIC_KEY || 'public_MKkAgILzTOKENA3I23kofiI60XY=';
            const urlEndpoint = process.env.IMAGEKIT_URL_ENDPOINT || envVars.IMAGEKIT_URL_ENDPOINT || 'https://ik.imagekit.io/jxfukxcqm/';

            if (!privateKey) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ configured: false, error: 'IMAGEKIT_PRIVATE_KEY not found in .env.local' }));
              return;
            }

            const token = crypto.randomUUID();
            const expire = Math.floor(Date.now() / 1000) + 1800;
            const signature = crypto
              .createHmac('sha1', privateKey)
              .update(token + String(expire))
              .digest('hex');

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ configured: true, token, expire, signature, publicKey, urlEndpoint }));
            return;
          }

          if (req.method === 'POST' && req.url === '/api/save-products') {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
              try {
                const parsed = JSON.parse(body);
                const filePath = path.resolve(__dirname, 'src/data/products.json');
                fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');

                // Auto Git Add, Commit & Push to GitHub
                exec(
                  'git add src/data/products.json && git commit -m "Auto-update products.json from Admin Panel" && git push origin main',
                  { cwd: __dirname },
                  (gitErr, stdout, stderr) => {
                    const gitSuccess = !gitErr;
                    if (gitErr) {
                      console.warn('⚠️ Git push warning/error:', gitErr.message);
                    } else {
                      console.log('🚀 Successfully committed & pushed products.json to GitHub main branch!');
                    }

                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                      success: true,
                      count: parsed.length,
                      gitPushed: gitSuccess,
                      gitOutput: stdout || stderr || (gitErr ? gitErr.message : 'OK')
                    }));
                  }
                );
              } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
              }
            });
            return;
          }
          next();
        });
      }
    }
  ],
});
