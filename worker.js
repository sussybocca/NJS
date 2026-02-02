// worker.js - Complete Node-in-Browser Cloudflare Worker
export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname;
        
        // Route handling
        if (path === '/') {
            return serveHomePage();
        } else if (path === '/runtime') {
            return serveRuntime();
        } else if (path === '/compile') {
            return handleCompile(request);
        } else if (path === '/api/compile') {
            return handleApiCompile(request);
        } else if (path === '/api/execute') {
            return handleApiExecute(request);
        } else if (path.startsWith('/package/')) {
            return handlePackage(request);
        } else if (path === '/playground') {
            return servePlayground();
        }
        
        return new Response('Node-in-Browser Worker', { 
            status: 200,
            headers: { 'Content-Type': 'text/plain' }
        });
    }
};

// ======================
// HOME PAGE
// ======================
function serveHomePage() {
    const html = `
    <!DOCTYPE html>
    <html>
    <head>
        <title>Node-in-Browser</title>
        <style>
            body { font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
            .container { background: #f5f5f5; padding: 20px; border-radius: 10px; }
            code { background: #333; color: #fff; padding: 2px 5px; border-radius: 3px; }
            textarea { width: 100%; height: 300px; font-family: monospace; }
            button { background: #0070f3; color: white; border: none; padding: 10px 20px; border-radius: 5px; cursor: pointer; }
        </style>
    </head>
    <body>
        <div class="container">
            <h1>🚀 Node-in-Browser Compiler</h1>
            <p>Write hybrid HTML/Node.js applications in .njs files</p>
            
            <h3>Example .njs file:</h3>
            <pre><code>
// .njs file format
html {
  <div id="app"></div>
}

css {
  body { font-family: Arial; }
  #app { color: blue; }
}

node {
  const express = require('express');
  const app = express();
  
  app.get('/', (req, res) => {
    res.send('Hello from browser Node.js!');
  });
  
  // Virtual server in browser
  const server = app.listen(3000, () => {
    console.log('Server running on port 3000 (virtual)');
  });
  
  // Update DOM
  document.getElementById('app').innerHTML = 
    '<h1>Node.js running in browser!</h1>';
}

typescript {
  interface User {
    name: string;
    age: number;
  }
  
  const user: User = { name: "John", age: 30 };
  console.log(user);
}
            </code></pre>
            
            <h3>Try it out:</h3>
            <form action="/compile" method="POST">
                <textarea name="code" placeholder="Paste your .njs code here">
html {
  <div id="app">Loading...</div>
}

css {
  body { font-family: system-ui; padding: 20px; }
  #app { color: #0070f3; }
}

node {
  const os = require('os');
  const path = require('path');
  
  document.getElementById('app').innerHTML = \`
    <h2>Node.js in Browser!</h2>
    <p>Platform: \${os.platform()}</p>
    <p>Architecture: \${os.arch()}</p>
    <p>Path join example: \${path.join('users', 'docs', 'file.txt')}</p>
  \`;
}
                </textarea><br>
                <button type="submit">Compile & Run</button>
            </form>
            
            <p>Or use our API:</p>
            <pre><code>
curl -X POST https://your-worker.workers.dev/api/compile \\
  -H "Content-Type: application/json" \\
  -d '{"code": "html { <div>Hello</div> } node { console.log('Hi'); }"}'
            </code></pre>
        </div>
    </body>
    </html>`;
    
    return new Response(html, {
        headers: { 'Content-Type': 'text/html' }
    });
}

// ======================
// RUNTIME SERVER
// ======================
function serveRuntime() {
    const runtimeJS = `
// Node-in-Browser Runtime
class NIBRuntime {
    constructor() {
        this.modules = new Map();
        this.virtualFS = new Map();
        this.workerPort = null;
        this.init();
    }
    
    async init() {
        // Setup global object
        if (!window.__nib) window.__nib = this;
        
        // Polyfill globals
        this.polyfillGlobals();
        
        // Initialize virtual file system
        this.initVirtualFS();
        
        // Setup module system
        this.initModuleSystem();
        
        // Connect to Cloudflare Worker for package loading
        this.setupWorkerConnection();
        
        // Auto-execute embedded code
        this.autoExecute();
    }
    
    polyfillGlobals() {
        // process
        globalThis.process = {
            env: { NODE_ENV: 'browser' },
            argv: [],
            platform: 'browser',
            arch: 'wasm32',
            versions: { node: '18.0.0' },
            cwd: () => '/',
            nextTick: (fn) => Promise.resolve().then(fn),
            hrtime: () => [Date.now() / 1000, 0]
        };
        
        // Buffer
        globalThis.Buffer = class Buffer extends Uint8Array {
            static from(data, encoding = 'utf8') {
                if (typeof data === 'string') {
                    return new TextEncoder().encode(data);
                }
                return new Uint8Array(data);
            }
            static alloc(size) { return new Uint8Array(size); }
            static isBuffer(obj) { return obj instanceof Uint8Array; }
            toString(encoding = 'utf8') {
                return new TextDecoder().decode(this);
            }
        };
        
        // module, exports
        globalThis.module = { exports: {} };
        globalThis.exports = module.exports;
        
        // __dirname, __filename
        globalThis.__dirname = '/';
        globalThis.__filename = '/app.njs';
    }
    
    initVirtualFS() {
        const fs = {
            readFileSync: (path) => {
                const data = this.virtualFS.get(path);
                if (data === undefined) {
                    throw new Error(\`File not found: \${path}\`);
                }
                return data;
            },
            writeFileSync: (path, data) => {
                this.virtualFS.set(path, data);
            },
            existsSync: (path) => this.virtualFS.has(path),
            readdirSync: (path) => {
                return Array.from(this.virtualFS.keys())
                    .filter(key => key.startsWith(path))
                    .map(key => key.replace(path, '').split('/')[0]);
            },
            mkdirSync: (path) => {
                this.virtualFS.set(path.endsWith('/') ? path : path + '/', null);
            },
            statSync: (path) => ({
                isFile: () => !path.endsWith('/'),
                isDirectory: () => path.endsWith('/')
            })
        };
        
        this.modules.set('fs', fs);
    }
    
    initModuleSystem() {
        // Built-in modules
        const builtins = {
            'path': {
                join: (...parts) => parts.filter(p => p).join('/').replace(/\\/\\//g, '/'),
                resolve: (...parts) => '/' + parts.join('/').replace(/\\/\\//g, '/'),
                dirname: (path) => path.split('/').slice(0, -1).join('/') || '/',
                basename: (path) => path.split('/').pop()
            },
            'os': {
                platform: () => 'browser',
                arch: () => 'wasm32',
                cpus: () => [{ model: 'Browser Virtual CPU', speed: 0 }],
                totalmem: () => 1024 * 1024 * 1024, // 1GB
                freemem: () => 512 * 1024 * 1024,   // 512MB
                uptime: () => performance.now() / 1000
            },
            'events': class EventEmitter {
                constructor() {
                    this._events = new Map();
                }
                on(event, listener) {
                    if (!this._events.has(event)) this._events.set(event, []);
                    this._events.get(event).push(listener);
                }
                emit(event, ...args) {
                    if (this._events.has(event)) {
                        this._events.get(event).forEach(listener => listener(...args));
                    }
                }
                removeListener(event, listener) {
                    if (this._events.has(event)) {
                        const idx = this._events.get(event).indexOf(listener);
                        if (idx > -1) this._events.get(event).splice(idx, 1);
                    }
                }
            },
            'util': {
                inspect: (obj) => JSON.stringify(obj, null, 2),
                format: (format, ...args) => {
                    return format.replace(/%[sdifoO]/g, (match) => {
                        if (args.length === 0) return match;
                        return String(args.shift());
                    });
                },
                promisify: (fn) => (...args) => {
                    return new Promise((resolve, reject) => {
                        fn(...args, (err, result) => {
                            if (err) reject(err);
                            else resolve(result);
                        });
                    });
                }
            },
            'crypto': {
                randomBytes: (size) => {
                    const array = new Uint8Array(size);
                    crypto.getRandomValues(array);
                    return array;
                },
                createHash: () => ({
                    update: function(data) {
                        this.data = data;
                        return this;
                    },
                    digest: function(encoding = 'hex') {
                        // Simple hash simulation
                        let hash = 0;
                        for (let i = 0; i < this.data.length; i++) {
                            hash = ((hash << 5) - hash) + this.data.charCodeAt(i);
                            hash |= 0;
                        }
                        return hash.toString(16);
                    }
                })
            }
        };
        
        Object.entries(builtins).forEach(([name, module]) => {
            this.modules.set(name, module);
        });
        
        // Custom require function
        const requireCache = new Map();
        
        globalThis.require = (moduleName) => {
            // Check cache
            if (requireCache.has(moduleName)) {
                return requireCache.get(moduleName);
            }
            
            // Built-in modules
            if (this.modules.has(moduleName)) {
                requireCache.set(moduleName, this.modules.get(moduleName));
                return this.modules.get(moduleName);
            }
            
            // Try to fetch from worker
            throw new Error(\`Module \${moduleName} not found. Use fetchModule() to load it first.\`);
        };
        
        // Async module loader
        globalThis.fetchModule = async (moduleName) => {
            try {
                const response = await fetch(\`/package/\${moduleName}\`);
                if (!response.ok) throw new Error(\`Failed to fetch \${moduleName}\`);
                
                const code = await response.text();
                
                // Create module context
                const module = { exports: {} };
                const exports = module.exports;
                
                // Execute module code
                const fn = new Function('module', 'exports', 'require', code);
                fn(module, exports, globalThis.require);
                
                // Cache it
                this.modules.set(moduleName, module.exports);
                requireCache.set(moduleName, module.exports);
                
                return module.exports;
            } catch (error) {
                console.error(\`Failed to load module \${moduleName}:\`, error);
                throw error;
            }
        };
        
        // Allow importing npm modules via CDN fallback
        globalThis.importModule = async (moduleName) => {
            try {
                // Try our worker first
                return await globalThis.fetchModule(moduleName);
            } catch {
                // Fallback to CDN
                console.warn(\`Falling back to CDN for \${moduleName}\`);
                const module = await import(\`https://cdn.skypack.dev/\${moduleName}\`);
                this.modules.set(moduleName, module.default || module);
                return module.default || module;
            }
        };
    }
    
    setupWorkerConnection() {
        // For WebSocket/SSE connection to worker for real-time execution
        // Could be used for advanced features
    }
    
    autoExecute() {
        // Find and execute embedded scripts
        document.querySelectorAll('script[type="application/node"]').forEach(async (script) => {
            try {
                const code = script.textContent;
                await this.execute(code);
            } catch (error) {
                console.error('Node execution error:', error);
            }
        });
    }
    
    async execute(code, context = {}) {
        // Create execution context
        const sandbox = {
            ...globalThis,
            ...context,
            document,
            window,
            console,
            setTimeout,
            setInterval,
            clearTimeout,
            clearInterval,
            fetch,
            crypto,
            process: globalThis.process,
            Buffer: globalThis.Buffer,
            require: globalThis.require,
            fetchModule: globalThis.fetchModule,
            importModule: globalThis.importModule
        };
        
        // Wrap in async function
        const wrappedCode = \`
            (async function() {
                with (this) {
                    \${code}
                }
            }).call(this);
        \`;
        
        // Create function with context
        const func = new Function(...Object.keys(sandbox), \`return \${wrappedCode}\`);
        
        try {
            return await func(...Object.values(sandbox));
        } catch (error) {
            console.error('Execution error:', error);
            throw error;
        }
    }
    
    // TypeScript compiler (simplified)
    compileTypeScript(code) {
        // In a real implementation, you'd use TypeScript compiler
        // For now, strip types (very basic)
        return code
            .replace(/:\s*\w+(?:<[^>]*>)?(?=\s*[;=,)])/g, '') // Remove type annotations
            .replace(/interface\s+\w+\s*{[^}]*}/g, '') // Remove interfaces
            .replace(/type\s+\w+\s*=.*;/g, ''); // Remove type aliases
    }
}

// Initialize when page loads
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        window.nib = new NIBRuntime();
    });
} else {
    window.nib = new NIBRuntime();
}

// Global helpers
window.runNode = (code) => window.nib?.execute(code);
window.require = window.require || ((name) => window.nib?.require(name));
    `;
    
    return new Response(runtimeJS, {
        headers: { 
            'Content-Type': 'application/javascript',
            'Cache-Control': 'public, max-age=86400'
        }
    });
}

// ======================
// COMPILER HANDLERS
// ======================
async function handleCompile(request) {
    if (request.method === 'POST') {
        try {
            const formData = await request.formData();
            const code = formData.get('code') || '';
            
            // Parse .njs file
            const parsed = parseNJSFile(code);
            
            // Generate HTML
            const html = generateHTML(parsed);
            
            return new Response(html, {
                headers: { 'Content-Type': 'text/html' }
            });
        } catch (error) {
            return new Response(`Error: ${error.message}`, { status: 500 });
        }
    }
    
    // GET request - show form
    const html = `
    <!DOCTYPE html>
    <html>
    <head><title>Compile .njs</title></head>
    <body>
        <h1>Compile .njs File</h1>
        <form method="POST">
            <textarea name="code" rows="20" cols="80" placeholder="Enter .njs code"></textarea><br>
            <button type="submit">Compile</button>
        </form>
    </body>
    </html>`;
    
    return new Response(html, {
        headers: { 'Content-Type': 'text/html' }
    });
}

async function handleApiCompile(request) {
    if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
    }
    
    try {
        const { code, format = 'html' } = await request.json();
        
        if (!code) {
            return new Response(JSON.stringify({ error: 'No code provided' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' }
            });
        }
        
        const parsed = parseNJSFile(code);
        
        if (format === 'json') {
            return new Response(JSON.stringify(parsed), {
                headers: { 'Content-Type': 'application/json' }
            });
        } else {
            const html = generateHTML(parsed);
            return new Response(html, {
                headers: { 'Content-Type': 'text/html' }
            });
        }
    } catch (error) {
        return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' }
        });
    }
}

// ======================
// PACKAGE HANDLER
// ======================
async function handlePackage(request) {
    const url = new URL(request.url);
    const packagePath = url.pathname.replace('/package/', '');
    
    if (!packagePath) {
        return new Response('Package name required', { status: 400 });
    }
    
    try {
        // Parse package info
        const parts = packagePath.split('@');
        let packageName = parts[0];
        let version = parts[1] || 'latest';
        
        // Try to fetch from npm registry via JSDelivr
        const cdnUrl = `https://cdn.jsdelivr.net/npm/${packageName}@${version}`;
        
        // First try to get package.json to find main entry
        const pkgResponse = await fetch(`${cdnUrl}/package.json`);
        
        if (pkgResponse.ok) {
            const pkg = await pkgResponse.json();
            const mainFile = pkg.main || 'index.js';
            
            // Fetch the main file
            const fileResponse = await fetch(`${cdnUrl}/${mainFile}`);
            
            if (fileResponse.ok) {
                const content = await fileResponse.text();
                
                // Transform CommonJS to ES module
                const transformed = transformCommonJS(packageName, content);
                
                return new Response(transformed, {
                    headers: { 
                        'Content-Type': 'application/javascript',
                        'Cache-Control': 'public, max-age=3600'
                    }
                });
            }
        }
        
        // Fallback: try to fetch index.js directly
        const fallbackResponse = await fetch(`${cdnUrl}/index.js`);
        if (fallbackResponse.ok) {
            const content = await fallbackResponse.text();
            const transformed = transformCommonJS(packageName, content);
            
            return new Response(transformed, {
                headers: { 'Content-Type': 'application/javascript' }
            });
        }
        
        return new Response(`Package ${packagePath} not found`, { status: 404 });
        
    } catch (error) {
        return new Response(`Error fetching package: ${error.message}`, { status: 500 });
    }
}

// ======================
// EXECUTION HANDLER
// ======================
async function handleApiExecute(request) {
    if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
    }
    
    try {
        const { code, context = {} } = await request.json();
        
        // Simple server-side execution (limited)
        // Note: In production, this should be heavily sandboxed
        const result = await executeSandboxed(code, context);
        
        return new Response(JSON.stringify({ 
            success: true, 
            result,
            output: result?.toString() 
        }), {
            headers: { 'Content-Type': 'application/json' }
        });
    } catch (error) {
        return new Response(JSON.stringify({ 
            success: false, 
            error: error.message 
        }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' }
        });
    }
}

// ======================
// PLAYGROUND
// ======================
function servePlayground() {
    const html = `
    <!DOCTYPE html>
    <html>
    <head>
        <title>Node-in-Browser Playground</title>
        <script src="/runtime"></script>
        <style>
            * { box-sizing: border-box; }
            body { margin: 0; font-family: monospace; }
            #editor { 
                position: absolute;
                top: 0;
                left: 0;
                width: 50%;
                height: 100%;
                border-right: 2px solid #333;
            }
            #preview {
                position: absolute;
                top: 0;
                right: 0;
                width: 50%;
                height: 100%;
            }
            #output {
                position: absolute;
                bottom: 0;
                right: 0;
                width: 50%;
                height: 30%;
                background: #1e1e1e;
                color: #00ff00;
                padding: 10px;
                overflow: auto;
            }
            #run-btn {
                position: absolute;
                top: 10px;
                right: 10px;
                z-index: 100;
                background: #0070f3;
                color: white;
                border: none;
                padding: 10px 20px;
                border-radius: 5px;
                cursor: pointer;
            }
        </style>
    </head>
    <body>
        <div id="editor">
            <textarea id="code" style="width:100%;height:100%;padding:20px;font-family:monospace;font-size:14px;">
// Node-in-Browser Playground
// Write your .njs code here

html {
  <div id="app">
    <h1>Node-in-Browser Playground</h1>
    <button onclick="runCode()">Run Code</button>
    <div id="result"></div>
  </div>
}

css {
  body { margin: 20px; font-family: system-ui; }
  #app { max-width: 800px; margin: 0 auto; }
  #result { margin-top: 20px; padding: 20px; background: #f5f5f5; }
}

node {
  const os = require('os');
  const path = require('path');
  const util = require('util');
  
  console.log('Node.js running in browser!');
  console.log('Platform:', os.platform());
  console.log('Architecture:', os.arch());
  
  // Use Node.js modules
  const joinedPath = path.join('users', 'docs', 'file.txt');
  const formatted = util.format('Hello %s!', 'World');
  
  document.getElementById('result').innerHTML = \`
    <h3>Node.js Module Demo:</h3>
    <p>Path joined: <code>\${joinedPath}</code></p>
    <p>Util format: <code>\${formatted}</code></p>
    <p>Platform: <code>\${os.platform()}</code></p>
    <p>Uptime: <code>\${os.uptime().toFixed(2)} seconds</code></p>
  \`;
  
  // Virtual file system
  const fs = require('fs');
  fs.writeFileSync('/test.txt', 'Hello from virtual FS!');
  const content = fs.readFileSync('/test.txt', 'utf8');
  console.log('File content:', content);
}

typescript {
  interface DemoUser {
    name: string;
    age: number;
  }
  
  const user: DemoUser = { name: "TypeScript User", age: 25 };
  console.log('TypeScript user:', user);
  
  // This will be compiled to JavaScript
  const users: DemoUser[] = [
    { name: "Alice", age: 30 },
    { name: "Bob", age: 25 }
  ];
  
  const names = users.map(u => u.name).join(', ');
  console.log('User names:', names);
}
            </textarea>
        </div>
        <div id="preview">
            <iframe id="preview-frame" style="width:100%;height:70%;border:none;"></iframe>
        </div>
        <div id="output">
            <h4>Console Output:</h4>
            <div id="console-output"></div>
        </div>
        
        <button id="run-btn" onclick="runCode()">▶ Run Code</button>
        
        <script>
            let consoleOutput = [];
            const originalConsole = {
                log: console.log,
                error: console.error,
                warn: console.warn
            };
            
            function captureConsole() {
                console.log = function(...args) {
                    originalConsole.log(...args);
                    const message = args.map(arg => 
                        typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
                    ).join(' ');
                    consoleOutput.push({ type: 'log', message });
                    updateConsole();
                };
                
                console.error = function(...args) {
                    originalConsole.error(...args);
                    consoleOutput.push({ type: 'error', message: args.join(' ') });
                    updateConsole();
                };
                
                console.warn = function(...args) {
                    originalConsole.warn(...args);
                    consoleOutput.push({ type: 'warn', message: args.join(' ') });
                    updateConsole();
                };
            }
            
            function updateConsole() {
                const outputDiv = document.getElementById('console-output');
                outputDiv.innerHTML = consoleOutput.map(entry => 
                    \`<div class="\${entry.type}">\${entry.message}</div>\`
                ).join('');
                outputDiv.scrollTop = outputDiv.scrollHeight;
            }
            
            async function runCode() {
                const code = document.getElementById('code').value;
                consoleOutput = [];
                updateConsole();
                
                captureConsole();
                
                try {
                    // Send to compiler
                    const response = await fetch('/api/compile', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ code, format: 'html' })
                    });
                    
                    const html = await response.text();
                    
                    // Inject into iframe
                    const iframe = document.getElementById('preview-frame');
                    const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;
                    
                    iframeDoc.open();
                    iframeDoc.write(html);
                    iframeDoc.close();
                    
                } catch (error) {
                    console.error('Error:', error);
                }
            }
            
            // Initialize
            document.addEventListener('DOMContentLoaded', () => {
                runCode();
            });
        </script>
    </body>
    </html>`;
    
    return new Response(html, {
        headers: { 'Content-Type': 'text/html' }
    });
}

// ======================
// UTILITY FUNCTIONS
// ======================
function parseNJSFile(content) {
    const sections = {
        html: '',
        css: '',
        node: '',
        typescript: '',
        metadata: { imports: [] }
    };
    
    const lines = content.split('\n');
    let currentSection = null;
    let inBlock = false;
    let blockContent = [];
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        
        // Detect section start
        const sectionMatch = line.match(/^(\w+)\s*\{$/);
        if (sectionMatch && !inBlock) {
            // Save previous section
            if (currentSection && blockContent.length > 0) {
                sections[currentSection] = blockContent.join('\n').trim();
                blockContent = [];
            }
            
            currentSection = sectionMatch[1];
            inBlock = true;
            continue;
        }
        
        // Detect section end
        if (line === '}' && inBlock) {
            inBlock = false;
            if (currentSection && blockContent.length > 0) {
                sections[currentSection] = blockContent.join('\n').trim();
                blockContent = [];
            }
            continue;
        }
        
        // Import detection
        if (line.startsWith('// import')) {
            const importMatch = line.match(/\/\/ import\s+['"]([^'"]+)['"]/);
            if (importMatch) {
                sections.metadata.imports.push(importMatch[1]);
            }
            continue;
        }
        
        // If we're in a block, collect content
        if (inBlock && currentSection) {
            blockContent.push(lines[i]);
        }
    }
    
    // Handle any remaining content
    if (currentSection && blockContent.length > 0) {
        sections[currentSection] = blockContent.join('\n').trim();
    }
    
    return sections;
}

function generateHTML(parsed) {
    const { html, css, node, typescript, metadata } = parsed;
    
    // Compile TypeScript to JavaScript (simplified)
    const compiledJS = compileTypeScriptToJS(typescript);
    
    // Generate imports
    const imports = metadata.imports.map(pkg => 
        `<script type="module">
            window.__modules = window.__modules || {};
            window.__modules['${pkg}'] = await importModule('${pkg}');
        </script>`
    ).join('\n');
    
    return `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Node-in-Browser App</title>
    <style>
        ${css}
        
        /* Console styles */
        .nib-console {
            position: fixed;
            bottom: 0;
            left: 0;
            right: 0;
            height: 200px;
            background: #1e1e1e;
            color: #00ff00;
            font-family: monospace;
            overflow-y: auto;
            padding: 10px;
            border-top: 2px solid #333;
            z-index: 1000;
        }
        .nib-console .log { color: #00ff00; }
        .nib-console .error { color: #ff5555; }
        .nib-console .warn { color: #ffaa00; }
    </style>
    <script src="/runtime"></script>
    ${imports}
</head>
<body>
    ${html}
    
    <!-- Console container -->
    <div id="nib-console" class="nib-console" style="display: none;">
        <h4 style="margin: 0 0 10px 0; color: white;">Node Console</h4>
        <div id="console-output"></div>
    </div>
    
    <!-- Node.js code execution -->
    <script type="application/node">
        // Console setup
        const originalConsole = {
            log: console.log,
            error: console.error,
            warn: console.warn,
            info: console.info
        };
        
        const consoleDiv = document.getElementById('console-output');
        const consoleContainer = document.getElementById('nib-console');
        
        function hijackConsole() {
            console.log = function(...args) {
                originalConsole.log(...args);
                const msg = args.map(arg => 
                    typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)
                ).join(' ');
                addLog('log', msg);
            };
            
            console.error = function(...args) {
                originalConsole.error(...args);
                addLog('error', args.join(' '));
            };
            
            console.warn = function(...args) {
                originalConsole.warn(...args);
                addLog('warn', args.join(' '));
            };
            
            console.info = function(...args) {
                originalConsole.info(...args);
                addLog('info', args.join(' '));
            };
        }
        
        function addLog(type, message) {
            if (!consoleDiv) return;
            
            consoleContainer.style.display = 'block';
            const entry = document.createElement('div');
            entry.className = type;
            entry.textContent = \`[\${new Date().toLocaleTimeString()}] \${message}\`;
            consoleDiv.appendChild(entry);
            consoleDiv.scrollTop = consoleDiv.scrollHeight;
        }
        
        // Show console on Ctrl+~
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.key === '~') {
                consoleContainer.style.display = 
                    consoleContainer.style.display === 'none' ? 'block' : 'none';
            }
        });
        
        // Start execution
        (async function() {
            hijackConsole();
            
            try {
                // Node.js code
                ${node}
                
                // Compiled TypeScript code
                ${compiledJS}
                
                console.log('✅ Node-in-Browser app loaded successfully!');
            } catch (error) {
                console.error('❌ Execution error:', error);
            }
        })();
    </script>
</body>
</html>`;
}

function compileTypeScriptToJS(tsCode) {
    if (!tsCode.trim()) return '';
    
    // Very basic TypeScript to JavaScript conversion
    // In production, you'd use the TypeScript compiler API
    return tsCode
        .replace(/:\s*\w+(?:\s*<[^>]*>)?(?=\s*[;,)=])/g, '')
        .replace(/interface\s+\w+\s*{[\s\S]*?}/g, '')
        .replace(/type\s+\w+\s*=.*;/g, '')
        .replace(/declare\s+/g, '')
        .replace(/as\s+\w+/g, '');
}

function transformCommonJS(packageName, code) {
    // Transform CommonJS to ES module
    return `
// Transformed module: ${packageName}
const module = { exports: {} };
const exports = module.exports;

(function() {
${code}
})();

export default module.exports;
export { module.exports as ${packageName.replace(/[^a-zA-Z0-9_$]/g, '_')} };
`;
}

async function executeSandboxed(code, context) {
    // Create a simple sandbox for server-side execution
    // Note: This is not secure for production use!
    const sandbox = {
        console: {
            log: (...args) => args.join(' '),
            error: (...args) => args.join(' ')
        },
        setTimeout: () => {},
        setInterval: () => {},
        clearTimeout: () => {},
        clearInterval: () => {},
        ...context
    };
    
    // Very limited execution
    try {
        const func = new Function(...Object.keys(sandbox), `
            try {
                ${code}
                return "Execution completed";
            } catch (e) {
                return "Error: " + e.message;
            }
        `);
        
        return func(...Object.values(sandbox));
    } catch (error) {
        throw new Error(`Sandbox execution error: ${error.message}`);
    }
}
