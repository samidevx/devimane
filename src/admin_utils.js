import defaultProducts from './data/products.json';

const STORAGE_KEY = 'store_products_data_v2';
const GITHUB_TOKEN_KEY = 'store_admin_github_token';
const GITHUB_REPO_KEY = 'store_admin_github_repo';
const DEFAULT_REPO = 'samidevx/devimane';
const DEFAULT_BRANCH = 'main';
const DEFAULT_PATH = 'src/data/products.json';

// --- IMAGEKIT.IO CONFIG KEYS ---
const IK_ENDPOINT_KEY = 'store_admin_imagekit_endpoint';
const IK_PUBLIC_KEY = 'store_admin_imagekit_public_key';
const IK_PRIVATE_KEY = 'store_admin_imagekit_private_key';
const IK_AUTH_URL_KEY = 'store_admin_imagekit_auth_url';
const IK_FOLDER_KEY = 'store_admin_imagekit_folder';

const DEFAULT_IK_ENDPOINT = 'https://ik.imagekit.io/jxfukxcqm/';
const DEFAULT_IK_PUBLIC_KEY = 'public_MKkAgILzTOKENA3I23kofiI60XY=';
const DEFAULT_IK_FOLDER = '/products';

// --- AUTH & PASSWORD SECURITY ---
const AUTH_SALT = '_x10_store_secure_salt_2026_';
// SHA-256 salted hash of initial default 'admin123'
const DEFAULT_PASS_HASH = 'feb4bc5695b1cffe2cbf58d5bfdd5a942515d6bbb40e54ecae184e4268ccc6ad';
const HASH_STORAGE_KEY = 'store_admin_pass_hash_v1';
const FAILED_ATTEMPTS_KEY = 'store_admin_failed_attempts';
const LOCKOUT_KEY = 'store_admin_lockout_time';
const SESSION_KEY = 'store_admin_auth_session';

// One-way SHA-256 cryptographic hashing with Salt
const hashPassword = async (pass) => {
    const encoder = new TextEncoder();
    const data = encoder.encode(pass + AUTH_SALT);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
};

// Helper to safely load products from localStorage or fall back to products.json
const loadProducts = () => {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed;
            }
        }
    } catch (e) {
        console.warn('Failed to parse products from localStorage:', e);
    }
    return JSON.parse(JSON.stringify(defaultProducts));
};

let currentProducts = loadProducts();

// Encode string to UTF-8 Base64 (supporting Unicode & emojis)
const toBase64Utf8 = (str) => {
    return btoa(unescape(encodeURIComponent(str)));
};

export const adminUtils = {
    // Read products list
    getProducts: () => {
        return currentProducts;
    },

    // Get single product by id
    getProduct: (id) => {
        return currentProducts.find(p => p.id === id) || null;
    },

    // =========================================================================
    // AUTHENTICATION & PASSWORD SECURITY
    // =========================================================================

    // Check if user has an active authenticated session
    isAuthenticated: () => {
        try {
            const raw = sessionStorage.getItem(SESSION_KEY);
            if (!raw) return false;
            const session = JSON.parse(raw);
            if (session.expiresAt && Date.now() < session.expiresAt) {
                return true;
            }
        } catch (e) {}
        return false;
    },

    // Get remaining lockout time in seconds
    getLockoutSeconds: () => {
        const lockoutTime = Number(localStorage.getItem(LOCKOUT_KEY) || 0);
        const remaining = Math.ceil((lockoutTime - Date.now()) / 1000);
        return remaining > 0 ? remaining : 0;
    },

    // Verify password & login (with rate limiting / brute force prevention)
    login: async (inputPass) => {
        // 1. Check if user is locked out
        const lockSec = adminUtils.getLockoutSeconds();
        if (lockSec > 0) {
            return {
                success: false,
                locked: true,
                message: `Trop de tentatives erronées. Réessayez dans ${lockSec} secondes.`
            };
        }

        // 2. Hash input and compare with stored hash
        const inputHash = await hashPassword(inputPass);
        const targetHash = localStorage.getItem(HASH_STORAGE_KEY) || DEFAULT_PASS_HASH;

        if (inputHash === targetHash) {
            // Success: Reset failed attempts and set 24h expiration session
            localStorage.removeItem(FAILED_ATTEMPTS_KEY);
            localStorage.removeItem(LOCKOUT_KEY);
            const session = {
                authenticated: true,
                createdAt: Date.now(),
                expiresAt: Date.now() + 24 * 60 * 60 * 1000 // 24 hours
            };
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
            sessionStorage.setItem('admin_auth', 'true');
            return { success: true };
        } else {
            // Failed attempt: increment counter
            let attempts = Number(localStorage.getItem(FAILED_ATTEMPTS_KEY) || 0) + 1;
            localStorage.setItem(FAILED_ATTEMPTS_KEY, String(attempts));

            if (attempts >= 5) {
                // Lock out for 5 minutes
                const lockoutUntil = Date.now() + 5 * 60 * 1000;
                localStorage.setItem(LOCKOUT_KEY, String(lockoutUntil));
                return {
                    success: false,
                    locked: true,
                    message: '5 tentatives incorrectes consécutives. Accès bloqué pendant 5 minutes.'
                };
            }

            const remaining = 5 - attempts;
            return {
                success: false,
                locked: false,
                remainingAttempts: remaining,
                message: `Mot de passe incorrect. Il vous reste ${remaining} tentative${remaining > 1 ? 's' : ''}.`
            };
        }
    },

    // Logout
    logout: () => {
        sessionStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem('admin_auth');
    },

    // Change Password
    changePassword: async (oldPass, newPass) => {
        if (!newPass || newPass.length < 6) {
            return {
                success: false,
                error: 'Le nouveau mot de passe doit comporter au moins 6 caractères.'
            };
        }

        const oldHash = await hashPassword(oldPass);
        const currentHash = localStorage.getItem(HASH_STORAGE_KEY) || DEFAULT_PASS_HASH;

        if (oldHash !== currentHash) {
            return {
                success: false,
                error: 'L\'ancien mot de passe est incorrect.'
            };
        }

        const newHash = await hashPassword(newPass);
        localStorage.setItem(HASH_STORAGE_KEY, newHash);
        return {
            success: true,
            newHash: newHash,
            message: 'Mot de passe sécurisé et mis à jour avec succès !'
        };
    },

    // Helper to generate hash for custom code setting
    generateHash: async (pass) => {
        return await hashPassword(pass);
    },

    // =========================================================================
    // GITHUB SETTINGS & SYNC
    // =========================================================================
    getGitHubConfig: () => {
        return {
            repo: localStorage.getItem(GITHUB_REPO_KEY) || DEFAULT_REPO,
            branch: DEFAULT_BRANCH,
            path: DEFAULT_PATH,
            token: localStorage.getItem(GITHUB_TOKEN_KEY) || ''
        };
    },

    setGitHubConfig: ({ token, repo }) => {
        if (token !== undefined) {
            localStorage.setItem(GITHUB_TOKEN_KEY, token.trim());
        }
        if (repo !== undefined) {
            localStorage.setItem(GITHUB_REPO_KEY, repo.trim() || DEFAULT_REPO);
        }
    },

    // Direct push to GitHub via GitHub Contents REST API
    pushToGitHubAPI: async (products) => {
        const cfg = adminUtils.getGitHubConfig();
        if (!cfg.token) {
            return {
                success: false,
                error: 'GitHub Token manquant. Allez dans Settings pour configurer votre GitHub Personal Access Token (PAT).'
            };
        }

        try {
            const getUrl = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}?ref=${cfg.branch}&_t=${Date.now()}`;
            const getRes = await fetch(getUrl, {
                headers: {
                    'Authorization': `token ${cfg.token}`,
                    'Accept': 'application/vnd.github.v3+json'
                }
            });

            if (!getRes.ok) {
                const errData = await getRes.json().catch(() => ({}));
                throw new Error(errData.message || `Impossible de lire ${cfg.path} sur GitHub (${getRes.status})`);
            }

            const fileData = await getRes.json();
            const currentSha = fileData.sha;

            // Prepare UTF-8 Base64 content
            const jsonString = JSON.stringify(products, null, 2);
            const contentBase64 = toBase64Utf8(jsonString);

            // Commit and push
            const putUrl = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}`;
            const putRes = await fetch(putUrl, {
                method: 'PUT',
                headers: {
                    'Authorization': `token ${cfg.token}`,
                    'Accept': 'application/vnd.github.v3+json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    message: `Auto-update products.json from Store Admin [${products.length} products]`,
                    content: contentBase64,
                    sha: currentSha,
                    branch: cfg.branch
                })
            });

            if (!putRes.ok) {
                const errData = await putRes.json().catch(() => ({}));
                throw new Error(errData.message || `Erreur commit GitHub (${putRes.status})`);
            }

            const commitData = await putRes.json();
            return {
                success: true,
                commitUrl: commitData.commit?.html_url || `https://github.com/${cfg.repo}/commits/${cfg.branch}`,
                message: 'Committed and pushed to GitHub main branch!'
            };
        } catch (e) {
            return {
                success: false,
                error: e.message
            };
        }
    },

    // Central Save Method (LocalStorage + Dev-Server Git Push + GitHub API Fallback)
    persistAndSync: async (products) => {
        currentProducts = products;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
        } catch (e) {
            console.error('Failed to write products to localStorage:', e);
        }

        // 1. Try local dev-server endpoint
        try {
            const res = await fetch('/api/save-products', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(products)
            });

            if (res.ok) {
                const data = await res.json();
                if (data.gitPushed) {
                    return {
                        success: true,
                        method: 'local_git_push',
                        message: 'Sauvegardé et poussé automatiquement sur GitHub (branche main) !'
                    };
                }
            }
        } catch (e) {
            // Local dev server not reachable
        }

        // 2. If running on GitHub Pages or local git push failed, use GitHub REST API directly
        const cfg = adminUtils.getGitHubConfig();
        if (cfg.token) {
            const ghRes = await adminUtils.pushToGitHubAPI(products);
            if (ghRes.success) {
                return {
                    success: true,
                    method: 'github_api',
                    commitUrl: ghRes.commitUrl,
                    message: 'Commit & Push effectué avec succès sur GitHub !'
                };
            } else {
                return {
                    success: false,
                    error: `Erreur GitHub API: ${ghRes.error}`
                };
            }
        }

        return {
            success: true,
            method: 'local_only',
            warning: 'Sauvegardé en mémoire locale. Pour pousser automatiquement sur GitHub depuis ce domaine, ajoutez votre GitHub Token dans Paramètres.'
        };
    },

    // Add or Update product
    upsertProduct: async (product) => {
        const list = [...currentProducts];
        const index = list.findIndex(p => p.id === product.id);
        if (index > -1) {
            list[index] = { ...list[index], ...product };
        } else {
            list.unshift(product);
        }
        return await adminUtils.persistAndSync(list);
    },

    // Duplicate product
    duplicateProduct: async (id) => {
        const original = currentProducts.find(p => p.id === id);
        if (!original) return null;

        let newId = `${original.id}-copy`;
        let counter = 1;
        while (currentProducts.some(p => p.id === newId)) {
            newId = `${original.id}-copy-${counter++}`;
        }

        const clone = JSON.parse(JSON.stringify(original));
        clone.id = newId;
        clone.title = `${original.title} (Copie)`;
        if (clone.code) {
            clone.code = `${original.code}-C`;
        }

        const list = [clone, ...currentProducts];
        await adminUtils.persistAndSync(list);
        return clone;
    },

    // Delete product
    deleteProduct: async (id) => {
        const list = currentProducts.filter(p => p.id !== id);
        return await adminUtils.persistAndSync(list);
    },

    // Toggle HomePage visibility
    toggleHomePage: async (id) => {
        const list = [...currentProducts];
        const item = list.find(p => p.id === id);
        if (item) {
            const isVis = item.homePage === 'yes' || item.displayHomePage === 'yes' || item.homePage === true || item.displayHomePage === true || (item.homePage === undefined && item.displayHomePage === undefined);
            const nextState = isVis ? 'no' : 'yes';
            item.homePage = nextState;
            item.displayHomePage = nextState;
            await adminUtils.persistAndSync(list);
            return nextState;
        }
        return null;
    },

    // Export current products as downloadable products.json
    exportJSON: () => {
        return JSON.stringify(currentProducts, null, 2);
    },

    // Import products from JSON string
    importJSON: async (jsonString) => {
        try {
            const parsed = JSON.parse(jsonString);
            if (!Array.isArray(parsed)) throw new Error('Le fichier doit contenir un tableau JSON de produits.');
            if (parsed.length === 0) throw new Error('Le fichier est vide.');
            if (!parsed[0].id || !parsed[0].title) throw new Error('Structure JSON invalide: id et title sont requis.');

            const res = await adminUtils.persistAndSync(parsed);
            return { success: true, count: parsed.length, syncRes: res };
        } catch (e) {
            return { success: false, error: e.message };
        }
    },

    // Reset to initial bundled products.json
    resetToDefault: async () => {
        const def = JSON.parse(JSON.stringify(defaultProducts));
        await adminUtils.persistAndSync(def);
        return def;
    },

    // Fetch orders
    fetchOrders: async (webhookUrl) => {
        try {
            if (webhookUrl) {
                const response = await fetch(webhookUrl);
                if (response.ok) return await response.json();
            }
            return JSON.parse(localStorage.getItem('captured_orders') || sessionStorage.getItem('captured_orders') || '[]');
        } catch (e) {
            return JSON.parse(localStorage.getItem('captured_orders') || sessionStorage.getItem('captured_orders') || '[]');
        }
    },

    // =========================================================================
    // IMAGEKIT.IO CONFIG & DIRECT UPLOAD
    // =========================================================================
    getImageKitConfig: () => {
        return {
            urlEndpoint: localStorage.getItem(IK_ENDPOINT_KEY) || DEFAULT_IK_ENDPOINT,
            publicKey: localStorage.getItem(IK_PUBLIC_KEY) || DEFAULT_IK_PUBLIC_KEY,
            privateKey: localStorage.getItem(IK_PRIVATE_KEY) || '',
            authEndpoint: localStorage.getItem(IK_AUTH_URL_KEY) || '',
            folder: localStorage.getItem(IK_FOLDER_KEY) || DEFAULT_IK_FOLDER
        };
    },

    setImageKitConfig: ({ urlEndpoint, publicKey, privateKey, authEndpoint, folder }) => {
        if (urlEndpoint !== undefined) localStorage.setItem(IK_ENDPOINT_KEY, urlEndpoint.trim() || DEFAULT_IK_ENDPOINT);
        if (publicKey !== undefined) localStorage.setItem(IK_PUBLIC_KEY, publicKey.trim() || DEFAULT_IK_PUBLIC_KEY);
        if (privateKey !== undefined) localStorage.setItem(IK_PRIVATE_KEY, privateKey.trim());
        if (authEndpoint !== undefined) localStorage.setItem(IK_AUTH_URL_KEY, authEndpoint.trim());
        if (folder !== undefined) localStorage.setItem(IK_FOLDER_KEY, folder.trim() || DEFAULT_IK_FOLDER);
    },

    /** Generate HMAC-SHA1 upload signature in-browser via Web Crypto API. */
    signImageKitParams: async (privateKey) => {
        const token = (crypto?.randomUUID)
            ? crypto.randomUUID()
            : `ik-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
        const expire = Math.floor(Date.now() / 1000) + 1800;
        const enc = new TextEncoder();
        const cryptoKey = await crypto.subtle.importKey(
            'raw',
            enc.encode(privateKey),
            { name: 'HMAC', hash: 'SHA-1' },
            false,
            ['sign']
        );
        const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(token + String(expire)));
        const signature = Array.from(new Uint8Array(sigBuf))
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');
        return { token, expire, signature };
    },

    /** Resolve ImageKit auth signature from custom authEndpoint, local Vite server, or localStorage privateKey. */
    getImageKitAuthParams: async () => {
        const cfg = adminUtils.getImageKitConfig();

        // 1. Custom remote auth endpoint (if configured)
        if (cfg.authEndpoint) {
            const res = await fetch(cfg.authEndpoint);
            if (!res.ok) throw new Error(`Auth endpoint error (${res.status})`);
            const data = await res.json();
            if (data.signature && data.token && data.expire) {
                return { ...data, publicKey: data.publicKey || cfg.publicKey, source: 'custom_endpoint' };
            }
            throw new Error('Auth endpoint response missing token/expire/signature.');
        }

        // 2. Local Vite dev server (/api/imagekit-auth reading .env.local)
        try {
            const res = await fetch('/api/imagekit-auth');
            const ctype = res.headers.get('content-type') || '';
            if (res.ok && ctype.includes('application/json')) {
                const data = await res.json();
                if (data.configured && data.signature && data.token && data.expire) {
                    return { ...data, publicKey: data.publicKey || cfg.publicKey, source: 'local_dev' };
                }
            }
        } catch (e) {
            // Static host without local middleware; continue to browser key fallback
        }

        // 3. LocalStorage Private Key (for GitHub Pages / static admin browser session)
        if (cfg.privateKey) {
            const signed = await adminUtils.signImageKitParams(cfg.privateKey);
            return { ...signed, publicKey: cfg.publicKey, source: 'browser_key' };
        }

        const err = new Error('Clé privée ImageKit non configurée dans ce navigateur.');
        err.code = 'MISSING_IK_AUTH';
        throw err;
    },

    /** Upload a File/Blob directly to ImageKit.io with progress callback. */
    uploadToImageKit: async (file, { folder, onProgress } = {}) => {
        if (!file) throw new Error('Aucun fichier sélectionné.');
        if (file.size > 25 * 1024 * 1024) {
            throw new Error(`Le fichier "${file.name}" dépasse 25 MB.`);
        }

        const cfg = adminUtils.getImageKitConfig();
        const auth = await adminUtils.getImageKitAuthParams();
        const cleanName = (file.name || `image-${Date.now()}.webp`)
            .replace(/[^a-zA-Z0-9._-]/g, '-');
        const targetFolder = folder || cfg.folder || DEFAULT_IK_FOLDER;

        const formData = new FormData();
        formData.append('file', file);
        formData.append('fileName', cleanName);
        formData.append('publicKey', auth.publicKey || cfg.publicKey);
        formData.append('signature', auth.signature);
        formData.append('expire', String(auth.expire));
        formData.append('token', auth.token);
        formData.append('useUniqueFileName', 'true');
        if (targetFolder) {
            formData.append('folder', targetFolder.startsWith('/') ? targetFolder : `/${targetFolder}`);
        }

        return await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', 'https://upload.imagekit.io/api/v1/files/upload', true);

            xhr.upload.onprogress = (ev) => {
                if (ev.lengthComputable && typeof onProgress === 'function') {
                    onProgress(Math.round((ev.loaded / ev.total) * 100));
                }
            };

            xhr.onload = () => {
                let data = {};
                try {
                    data = JSON.parse(xhr.responseText || '{}');
                } catch (e) {
                    // ignore
                }
                if (xhr.status >= 200 && xhr.status < 300 && data.url) {
                    resolve({
                        success: true,
                        url: data.url,
                        thumbnailUrl: data.thumbnailUrl || data.url,
                        fileId: data.fileId,
                        name: data.name
                    });
                } else {
                    reject(new Error(data.message || `ImageKit upload failed (${xhr.status})`));
                }
            };

            xhr.onerror = () => reject(new Error('Erreur réseau lors de l\'upload vers ImageKit.io'));
            xhr.send(formData);
        });
    }
};
