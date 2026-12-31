import { SQLITE_SHIM_CODE, SQLITE_SHIM_CJS_CODE } from "@/lib/sqlite-shim";
import { detectWorkspaceStack } from "@/lib/workspace-paths";

export const PREWARMED_BASE_DEPENDENCIES: Record<string, string> = {
    react: "^19.0.0",
    "react-dom": "^19.0.0",
    "lucide-react": "^1.16.0",
    clsx: "^2.1.1",
    "tailwind-merge": "^3.0.0",
    express: "^4.21.2",
    cors: "^2.8.5",
};

export const PREWARMED_V2_UI_DEPENDENCIES: Record<string, string> = {
    "class-variance-authority": "^0.7.1",
    motion: "^12.0.0",
    "@radix-ui/react-dialog": "^1.1.0",
    "@radix-ui/react-tabs": "^1.1.0",
    "@radix-ui/react-dropdown-menu": "^2.1.0",
    "@radix-ui/react-slot": "^1.1.0",
};

export const PREWARMED_BASE_DEV_DEPENDENCIES: Record<string, string> = {
    "@tailwindcss/vite": "^4.0.0",
    "@vitejs/plugin-react": "^4.3.4",
    tailwindcss: "^4.0.0",
    vite: "^6.0.0",
};

const ALL_PREWARMED_PACKAGES = new Set([
    ...Object.keys(PREWARMED_BASE_DEPENDENCIES),
    ...Object.keys(PREWARMED_BASE_DEV_DEPENDENCIES),
]);

export const STANDARD_TAILWIND_CSS = '@import "tailwindcss";\n';

/**
 * Normalizes Tailwind CSS v3 directives (`@tailwind base/components/utilities`)
 * into Tailwind CSS v4 (`@import "tailwindcss";`), ensures any external `@import url(...)`
 * precedes `@import "tailwindcss";` per CSS/LightningCSS rules, and preserves `:root`/`@theme` tokens.
 */
export function normalizeCssForTailwindV4(rawCss: string): string {
    const trimmed = rawCss.trim();
    if (!trimmed) return STANDARD_TAILWIND_CSS;

    const externalImports: string[] = [];
    const remainingLines: string[] = [];

    for (const line of rawCss.split(/\r?\n/)) {
        const cleanLine = line.trim();
        if (/@tailwind\s+(?:base|components|utilities)\s*;?/.test(cleanLine)) {
            continue;
        }
        if (/^@import\s+(?:url\([^)]+\)|["']https?:\/\/[^"']+["'])\s{0,20};?$/.test(cleanLine)) {
            externalImports.push(cleanLine.endsWith(";") ? cleanLine : `${cleanLine};`);
            continue;
        }
        remainingLines.push(line);
    }

    let body = remainingLines.join("\n").trim();
    const hasTailwindImport = /@import\s+["']tailwindcss["']/.test(body);

    if (!hasTailwindImport) {
        body = body ? `${STANDARD_TAILWIND_CSS}\n${body}` : STANDARD_TAILWIND_CSS.trimEnd();
    } else if (externalImports.length > 0) {
        body = body.replace(/@import\s+["']tailwindcss["']\s*;?\s*\n*/, "").trim();
        body = body ? `${STANDARD_TAILWIND_CSS}\n${body}` : STANDARD_TAILWIND_CSS.trimEnd();
    }

    const prefix = externalImports.length > 0 ? `${externalImports.join("\n")}\n\n` : "";
    const combined = `${prefix}${body}`.trimEnd();
    return `${combined}\n`;
}

/**
 * Checks whether a package.json uses only dependencies already pre-installed in
 * the custom E2B base template, allowing instant `npm install` bypass.
 */
export function requiresExtraNpmInstall(pkg: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
}): boolean {
    const allDeps = {
        ...(pkg.dependencies ?? {}),
        ...(pkg.devDependencies ?? {}),
    };
    return Object.keys(allDeps).some((pkgName) => !ALL_PREWARMED_PACKAGES.has(pkgName.trim()));
}

/**
 * Merges core React/Vite/Tailwind v4 defaults, optional Express backend packages,
 * and AI-requested dependencies into a valid `package.json` structure.
 */
export function mergeStandardPackageJson(
    rawPkgCode: string | undefined,
    opts: {
        userDeps: Record<string, string>;
        hasServerJs: boolean;
        isCjsBackend?: boolean;
        hasScssFiles?: boolean;
        ensureTailwindDevDeps?: boolean;
        preserveMalformed?: boolean;
    }
): {
    jsonText: string | undefined;
    dependencies: Record<string, string>;
    needsExtraInstall: boolean;
    changed: boolean;
} {
    const serverEntry = opts.isCjsBackend ? "server.cjs" : "server.js";
    const backendDeps: Record<string, string> = opts.hasServerJs
        ? { express: "^4.21.2", cors: "^2.8.5" }
        : {};
    const devScript = opts.hasServerJs
        ? `PORT=3001 node ${serverEntry} & vite --host 0.0.0.0 --port 3000`
        : "vite --host 0.0.0.0 --port 3000";

    const coreDeps: Record<string, string> = {
        react: "^19.0.0",
        "react-dom": "^19.0.0",
        "lucide-react": "^1.16.0",
        clsx: "^2.1.1",
        "tailwind-merge": "^3.0.0",
    };

    const defaultDevDeps: Record<string, string> = {
        "@tailwindcss/vite": "^4.0.0",
        "@vitejs/plugin-react": "^4.3.4",
        tailwindcss: "^4.0.0",
        vite: "^6.0.0",
    };

    if (!rawPkgCode) {
        const mergedDeps = {
            ...coreDeps,
            ...backendDeps,
            ...opts.userDeps,
        };
        const freshPkg = {
            name: "zephyre-app",
            version: "1.0.0",
            type: "module",
            scripts: {
                dev: devScript,
                build: "vite build",
                ...(opts.hasServerJs ? { start: `node ${serverEntry}` } : {}),
            },
            dependencies: mergedDeps,
            devDependencies: defaultDevDeps,
        };
        return {
            jsonText: JSON.stringify(freshPkg, null, 2),
            dependencies: mergedDeps,
            needsExtraInstall: requiresExtraNpmInstall(freshPkg),
            changed: true,
        };
    }

    let parsed: {
        name?: string;
        version?: string;
        type?: string;
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
    } | null = null;

    try {
        const p = JSON.parse(rawPkgCode);
        if (p && typeof p === "object" && !Array.isArray(p)) {
            parsed = p;
        }
    } catch {
        parsed = null;
    }

    if (!parsed) {
        if (opts.preserveMalformed) {
            return {
                jsonText: rawPkgCode,
                dependencies: { ...opts.userDeps },
                needsExtraInstall: true,
                changed: false,
            };
        }
        return mergeStandardPackageJson(undefined, opts);
    }

    const currentDeps =
        parsed.dependencies && typeof parsed.dependencies === "object" ? parsed.dependencies : {};
    const currentDevDeps =
        parsed.devDependencies && typeof parsed.devDependencies === "object"
            ? parsed.devDependencies
            : {};
    const nextDeps: Record<string, string> = {
        ...coreDeps,
        ...currentDeps,
        ...backendDeps,
        ...opts.userDeps,
    };
    const nextDevDeps: Record<string, string> = opts.ensureTailwindDevDeps
        ? { ...defaultDevDeps, ...currentDevDeps }
        : {
              "@vitejs/plugin-react": "^4.3.4",
              vite: "^6.0.0",
              ...currentDevDeps,
          };
    if (opts.hasScssFiles && !nextDevDeps.sass) {
        nextDevDeps.sass = "^1.86.0";
    }

    const depsChanged = Object.keys(nextDeps).some((k) => currentDeps[k] !== nextDeps[k]);
    const devDepsChanged = Boolean(
        (opts.ensureTailwindDevDeps &&
            (!currentDevDeps["tailwindcss"] || !currentDevDeps["@tailwindcss/vite"])) ||
            (opts.hasScssFiles && !currentDevDeps["sass"])
    );
    const scriptsObj =
        parsed.scripts && typeof parsed.scripts === "object" ? parsed.scripts : {};
    const needsBackendDev =
        opts.hasServerJs && (!scriptsObj.dev || !scriptsObj.dev.includes("server."));
    const needsTypeModule = parsed.type !== "module";

    if (!depsChanged && !devDepsChanged && !needsBackendDev && !needsTypeModule) {
        return {
            jsonText: rawPkgCode,
            dependencies: nextDeps,
            needsExtraInstall: requiresExtraNpmInstall({
                dependencies: currentDeps,
                devDependencies: currentDevDeps,
            }),
            changed: false,
        };
    }

    const updatedPkg = {
        ...parsed,
        name: parsed.name || "zephyre-app",
        version: parsed.version || "1.0.0",
        type: "module",
        scripts: {
            ...scriptsObj,
            dev: needsBackendDev ? devScript : scriptsObj.dev || devScript,
            build: scriptsObj.build || "vite build",
            ...(opts.hasServerJs
                ? { start: scriptsObj.start || `node ${serverEntry}` }
                : scriptsObj.start
                ? { start: scriptsObj.start }
                : {}),
        },
        dependencies: nextDeps,
        devDependencies: opts.ensureTailwindDevDeps
            ? nextDevDeps
            : { ...defaultDevDeps, ...currentDevDeps },
    };

    return {
        jsonText: JSON.stringify(updatedPkg, null, 2),
        dependencies: nextDeps,
        needsExtraInstall: requiresExtraNpmInstall(updatedPkg),
        changed: true,
    };
}

/**
 * Strips legacy Tailwind Play CDN script tags from React Vite `index.html` when
 * no inline `tailwind.config` customization requires runtime Play CDN compatibility.
 */
export function stripTailwindCdnScript(html: string): string {
    if (!html || /tailwind\.config\s*=/.test(html)) {
        return html;
    }
    return html.replace(
        /[ \t]{0,80}<script[^>]{0,500}\bsrc=["']https?:\/\/cdn\.tailwindcss\.com[^"']{0,500}["'][^>]{0,500}>\s{0,80}<\/script>\s{0,80}/gi,
        ""
    );
}

/**
 * Detects whether the project stack is Python or standard Node/React.
 */
export function detectStack(files: Record<string, { code: string }>): "python" | "react-node" {
    return detectWorkspaceStack(files);
}

export const STANDARD_VITE_CONFIG = `
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    cors: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
    watch: {
      usePolling: true,
      interval: 100,
      ignored: ['**/node_modules/**', '**/.git/**', '**/database.json', '**/database.sqlite*', '**/*.log'],
    },
    hmr: {
      clientPort: 443,
    },
  },
});
`.trim();

/** Projects are saved with the bridge of their day. Swap it for the current one. */
export function upgradeErrorBridge(html: string): string {
    const start = html.indexOf('<script id="zephyre-error-bridge">');
    const end = start === -1 ? -1 : html.indexOf("</script>", start);
    if (end === -1) return html;
    return html.slice(0, start) + ZEPHYRE_ERROR_BRIDGE_SCRIPT.trim() + html.slice(end + "</script>".length);
}

export const ZEPHYRE_ERROR_BRIDGE_SCRIPT = `
<script id="zephyre-error-bridge">
(function() {
  // Guard against SecurityError when third-party cookies / storage are blocked in iframe
  try {
    var _lsTest = '__zephyre_ls_test__';
    window.localStorage.setItem(_lsTest, '1');
    window.localStorage.removeItem(_lsTest);
  } catch (lsErr) {
    try {
      var _memStore = {};
      var _memStorage = {
        getItem: function(k) { return Object.prototype.hasOwnProperty.call(_memStore, k) ? _memStore[k] : null; },
        setItem: function(k, v) { _memStore[String(k)] = String(v); },
        removeItem: function(k) { delete _memStore[String(k)]; },
        clear: function() { _memStore = {}; },
        key: function(i) { return Object.keys(_memStore)[i] || null; },
        get length() { return Object.keys(_memStore).length; }
      };
      Object.defineProperty(window, 'localStorage', { value: _memStorage, configurable: true });
    } catch (e2) {}
  }

  // Tell the workspace what size this page was given, so it can correct a wrong one
  function reportSize() {
    try {
      window.parent.postMessage({ source: 'zephyre-preview-size', width: window.innerWidth, height: window.innerHeight }, '*');
    } catch(e) {}
  }
  window.addEventListener('resize', reportSize);
  window.addEventListener('load', reportSize);
  reportSize();

  var lastErrorKey = '';
  function sendError(data) {
    if (!data || !data.message) return;
    // Vite's own live-reload messages say nothing about the app
    if (/websocket (is )?closed (without opened|before the connection)|failed to connect to websocket|resizeobserver loop/i.test(String(data.message).split('\\n')[0])) return;
    window.__zephyre_last_error = data.message;
    window.__zephyre_error_caught = true;
    var key = (data.file || '') + ':' + (data.line || '') + ':' + data.message;
    if (key === lastErrorKey) return;
    lastErrorKey = key;
    try {
      window.parent.postMessage({
        source: 'zephyre-preview-error',
        category: data.category || 'runtime',
        message: data.message,
        file: data.file || '',
        line: data.line,
        column: data.column,
        codeFrame: data.codeFrame || '',
        stack: data.stack || data.message
      }, '*');
    } catch(e) {}
  }

  function clearError() {
    window.__zephyre_last_error = '';
    window.__zephyre_error_caught = false;
    if (lastErrorKey) {
      lastErrorKey = '';
      try {
        window.parent.postMessage({ source: 'zephyre-preview-clear' }, '*');
      } catch(e) {}
    }
  }

  // Interactive Element Inspector for Click-to-Prompt Target Selection
  var isInspectorActive = false;
  var hoverOutline = null;
  var hoverBadge = null;

  function ensureInspectorOverlay() {
    if (!hoverOutline && document.body) {
      hoverOutline = document.createElement('div');
      hoverOutline.id = 'zephyre-inspector-overlay';
      hoverOutline.style.cssText = 'position:fixed;pointer-events:none;z-index:999999;border:2px dashed #f97316;background:rgba(249,115,22,0.12);border-radius:4px;transition:all 40ms ease-out;display:none;';
      hoverBadge = document.createElement('div');
      hoverBadge.style.cssText = 'position:absolute;top:-22px;left:0;background:#f97316;color:#fff;font-size:10px;font-family:monospace;padding:1px 6px;border-radius:3px;font-weight:bold;white-space:nowrap;box-shadow:0 2px 4px rgba(0,0,0,0.5);';
      hoverOutline.appendChild(hoverBadge);
      document.body.appendChild(hoverOutline);
    }
  }

  window.addEventListener('message', function(ev) {
    if (ev.data && ev.data.type === 'zephyre-toggle-inspector') {
      isInspectorActive = Boolean(ev.data.enabled);
      ensureInspectorOverlay();
      if (!isInspectorActive && hoverOutline) {
        hoverOutline.style.display = 'none';
      }
    }
  });

  window.addEventListener('mousemove', function(e) {
    if (!isInspectorActive) return;
    ensureInspectorOverlay();
    var target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target || target === hoverOutline || (hoverOutline && hoverOutline.contains(target)) || target === document.body || target === document.documentElement) {
      if (hoverOutline) hoverOutline.style.display = 'none';
      return;
    }
    var rect = target.getBoundingClientRect();
    if (hoverOutline && hoverBadge) {
      hoverOutline.style.display = 'block';
      hoverOutline.style.top = rect.top + 'px';
      hoverOutline.style.left = rect.left + 'px';
      hoverOutline.style.width = rect.width + 'px';
      hoverOutline.style.height = rect.height + 'px';

      var tagName = target.tagName.toLowerCase();
      var textSnippet = (target.textContent || '').trim().slice(0, 25);
      hoverBadge.textContent = '<' + tagName + '> ' + (textSnippet ? '"' + textSnippet + '"' : '');
    }
  }, true);

  window.addEventListener('click', function(e) {
    if (!isInspectorActive) return;
    e.preventDefault();
    e.stopPropagation();
    var target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target) return;

    var tagName = target.tagName.toLowerCase();
    var textSnippet = (target.textContent || '').trim().slice(0, 35);
    var classes = (target.className && typeof target.className === 'string') ? target.className.slice(0, 80) : '';

    var componentHint = '';
    var curr = target;
    while (curr && curr !== document.body) {
      if (curr.getAttribute('data-component')) {
        componentHint = curr.getAttribute('data-component');
        break;
      }
      curr = curr.parentElement;
    }

    try {
      window.parent.postMessage({
        source: 'zephyre-element-inspected',
        tagName: tagName,
        classes: classes,
        textSnippet: textSnippet,
        componentHint: componentHint
      }, '*');
    } catch(err) {}

    isInspectorActive = false;
    if (hoverOutline) hoverOutline.style.display = 'none';
  }, true);

  // 1. Intercept customElements.define to catch Vite's ErrorOverlay instantiation directly
  if (window.customElements && typeof window.customElements.define === 'function') {
    var origDefine = window.customElements.define.bind(window.customElements);
    window.customElements.define = function(name, constructor, options) {
      if (name === 'vite-error-overlay') {
        class ZephyreErrorOverlay extends constructor {
          constructor(err, links) {
            super(err, links);
            try {
              if (err) {
                var filePath = (err.loc && err.loc.file) || err.id || '';
                var cleanPath = filePath.replace(/^\\/+/, '').replace(/^home\\/user\\/app\\//, '');
                var fullText = [
                  err.plugin ? ('[plugin:' + err.plugin + ']') : '',
                  cleanPath ? (cleanPath + ':') : '',
                  err.message,
                  err.frame
                ].filter(Boolean).join('\\n');
                sendError({
                  category: 'compile',
                  message: (err.message || 'Compilation error').trim(),
                  file: cleanPath,
                  line: err.loc ? err.loc.line : undefined,
                  column: err.loc ? err.loc.column : undefined,
                  codeFrame: err.frame || '',
                  stack: fullText || err.stack || err.message
                });
              }
            } catch(e) {}
          }
          close() {
            super.close();
            clearError();
          }
        }
        return origDefine(name, ZephyreErrorOverlay, options);
      }
      return origDefine(name, constructor, options);
    };
  }

  // 2. Intercept WebSocket messages from Vite dev server to catch HMR errors instantaneously
  if (window.WebSocket) {
    var OrigWebSocket = window.WebSocket;
    window.WebSocket = function(url, protocols) {
      var ws = new OrigWebSocket(url, protocols);
      ws.addEventListener('message', function(ev) {
        try {
          var data = JSON.parse(ev.data);
          if (data.type === 'error' && data.err) {
            var err = data.err;
            var filePath = (err.loc && err.loc.file) || err.id || '';
            var cleanPath = filePath.replace(/^\\/+/, '').replace(/^home\\/user\\/app\\//, '');
            var fullText = [
              err.plugin ? ('[plugin:' + err.plugin + ']') : '',
              cleanPath ? (cleanPath + ':') : '',
              err.message,
              err.frame
            ].filter(Boolean).join('\\n');
            sendError({
              category: 'compile',
              message: (err.message || 'Build error').trim(),
              file: cleanPath,
              line: err.loc ? err.loc.line : undefined,
              column: err.loc ? err.loc.column : undefined,
              codeFrame: err.frame || '',
              stack: fullText || err.stack || err.message
            });
          } else if (data.type === 'update' || data.type === 'connected') {
            setTimeout(function() {
              if (!document.querySelector('vite-error-overlay')) {
                clearError();
              }
            }, 150);
          }
        } catch(e) {}
      });
      return ws;
    };
    window.WebSocket.prototype = OrigWebSocket.prototype;
    window.WebSocket.CONNECTING = OrigWebSocket.CONNECTING;
    window.WebSocket.OPEN = OrigWebSocket.OPEN;
    window.WebSocket.CLOSING = OrigWebSocket.CLOSING;
    window.WebSocket.CLOSED = OrigWebSocket.CLOSED;
  }

  // 3. Global runtime and promise rejection catchers (capturing phase catches resource load failures)
  window.addEventListener('error', function(e) {
    var target = e.target;
    if (target && target !== window && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
      var src = target.src || target.href || 'resource';
      var filename = src.split('/').pop() || src;
      sendError({
        category: 'runtime',
        message: 'Failed to load asset or script: ' + filename,
        file: filename,
        stack: 'Failed to load network asset: ' + src
      });
      return;
    }
    var msg = e.message || 'Script error';
    sendError({
      category: 'runtime',
      message: msg,
      file: (e.filename || '').replace(/^home\\/user\\/app\\//, ''),
      line: e.lineno,
      column: e.colno,
      stack: e.error ? (e.error.stack || e.error.message) : msg
    });
  }, true);

  window.addEventListener('unhandledrejection', function(e) {
    var reason = e.reason;
    var msg = reason ? (reason.stack || reason.message || String(reason)) : 'Unhandled Promise Rejection';
    sendError({
      category: 'runtime',
      message: msg,
      stack: msg
    });
  });

  // 3a. Copy console output to the workspace Logs tab
  var consoleCount = 0;
  ['log', 'info', 'warn', 'error'].forEach(function(level) {
    var original = console[level];
    if (typeof original !== 'function') return;
    console[level] = function() {
      var args = Array.prototype.slice.call(arguments);
      original.apply(console, args);
      if (consoleCount >= 200) return;
      consoleCount++;
      try {
        var text = args.map(function(a) {
          if (a && a.stack) return String(a.stack);
          if (a && typeof a === 'object') { try { return JSON.stringify(a); } catch (jsonErr) { return Object.prototype.toString.call(a); } }
          return String(a);
        }).join(' ').slice(0, 1000);
        if (/^\\[vite\\]/.test(text) || /React DevTools/.test(text)) return;
        window.parent.postMessage({ source: 'zephyre-preview-console', level: level, text: text }, '*');
      } catch (postErr) {}
    };
  });

  // 3b. Intercept console.error for React 19 component render failures
  var origConsoleError = console.error;
  console.error = function() {
    var args = Array.prototype.slice.call(arguments);
    origConsoleError.apply(console, args);
    var firstArg = args[0];
    if (typeof firstArg === 'string' && (firstArg.includes('The above error occurred') || firstArg.includes('Uncaught Error'))) {
      sendError({
        category: 'runtime',
        message: firstArg.slice(0, 300),
        stack: args.map(function(a) { return typeof a === 'object' ? (a && a.stack ? a.stack : JSON.stringify(a)) : String(a); }).join('\\n')
      });
    }
  };

  // Watchdog: Only surface a notice if React truly encountered a fatal error after a generous grace period (20s)
  window.addEventListener('load', function() {
    setTimeout(function() {
      if (window.__zephyre_mounted) return;
      var root = document.getElementById('root');
      var loader = document.getElementById('zephyre-initial-loader');
      if (window.__zephyre_last_error && root && (!root.childNodes || root.childNodes.length === 0 || (root.childNodes.length === 1 && root.contains(loader)))) {
        sendError({
          category: 'runtime',
          crash: true,
          message: window.__zephyre_last_error,
          stack: window.__zephyre_last_error
        });
        if (loader) loader.remove();
        root.innerHTML = '<div style=\"min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#f87171;font-family:sans-serif;padding:2rem;\"><div style=\"max-width:540px;background:#18181b;padding:1.5rem;border-radius:1rem;border:1px solid #ef444433;box-shadow:0 20px 25px -5px rgba(0,0,0,0.5);\"><h3 style=\"font-weight:700;margin-bottom:0.5rem;color:#fca5a5;font-size:1.1rem;\">Application Runtime Notice</h3><p style=\"font-size:0.875rem;color:#a1a1aa;word-break:break-word;font-family:monospace;background:#09090b;padding:0.75rem;border-radius:0.5rem;border:1px solid #27272a;\">' + window.__zephyre_last_error + '</p><div style=\"margin-top:1rem;display:flex;gap:0.75rem;\"><button onclick=\"location.reload()\" style=\"padding:0.5rem 1rem;background:#ef4444;color:white;border:none;border-radius:0.5rem;font-size:0.75rem;cursor:pointer;font-weight:600;\">Reload App</button></div></div></div>';
      }
    }, 20000);
  });

  // 4. Fallback DOM inspector for <vite-error-overlay> ShadowRoot
  function checkViteOverlay() {
    var overlay = document.querySelector('vite-error-overlay');
    if (overlay && overlay.shadowRoot) {
      var root = overlay.shadowRoot;
      var msgEl = root.querySelector('.message-body');
      var fileEl = root.querySelector('.file');
      var frameEl = root.querySelector('.frame');
      var stackEl = root.querySelector('.stack');
      var rawText = (root.textContent || '').trim();
      var msg = (msgEl && msgEl.textContent ? msgEl.textContent : '') || rawText.split('\\n')[0] || 'Build error';
      var frame = frameEl ? frameEl.textContent : '';
      var fileText = fileEl ? fileEl.textContent : '';
      var stack = stackEl ? stackEl.textContent : rawText;

      var fileMatch = fileText.match(/(?:[a-zA-Z0-9_\\-\\.\\/]+\\.(?:jsx?|tsx?|css|json|html|py))/i) ||
                      rawText.match(/(?:[a-zA-Z0-9_\\-\\.\\/]+\\.(?:jsx?|tsx?|css|json|html|py))/i);
      var lineMatch = fileText.match(/:(\\d+)(?::(\\d+))?/) || rawText.match(/\\((\\d+):(\\d+)\\)/);

      sendError({
        category: 'compile',
        message: msg.trim(),
        file: fileMatch ? fileMatch[0].replace(/^home\\/user\\/app\\//, '') : '',
        line: lineMatch ? parseInt(lineMatch[1], 10) : undefined,
        column: lineMatch && lineMatch[2] ? parseInt(lineMatch[2], 10) : undefined,
        codeFrame: frame || rawText,
        stack: stack || rawText
      });
      return;
    }
    if (lastErrorKey && lastErrorKey.includes('compile') && !document.querySelector('vite-error-overlay')) {
      clearError();
    }
  }

  var observer = new MutationObserver(function() {
    setTimeout(checkViteOverlay, 30);
  });
  if (document.documentElement) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', function() {
      observer.observe(document.documentElement, { childList: true, subtree: true });
    });
  }

  // Periodic fallback check
  setInterval(checkViteOverlay, 400);
})();
</script>
`.trim();

export const ZEPHYRE_INITIAL_LOADER = `
<div id="zephyre-initial-loader" style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#09090b;color:#a1a1aa;font-family:system-ui,-apple-system,sans-serif;gap:12px;z-index:9999;">
  <div style="width:28px;height:28px;border:2.5px solid rgba(255,255,255,0.1);border-top-color:#f97316;border-radius:50%;animation:zephyre-spin 0.8s linear infinite;"></div>
  <div style="font-size:12px;font-weight:500;color:#d4d4d8;letter-spacing:0.02em;">Loading preview...</div>
  <style>@keyframes zephyre-spin{to{transform:rotate(360deg)}}</style>
</div>
`.trim();

export const ZEPHYRE_HMR_REPORTER_CODE = `
// Live mount verification and HMR compilation error reporter for Zephyre IDE
class ZephyreErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, message: (error && error.message) ? error.message : 'Application render error' };
  }
  componentDidCatch(error, info) {
    try {
      window.__zephyre_error_caught = true;
      window.__zephyre_last_error = this.state.message;
      var loader = document.getElementById('zephyre-initial-loader');
      if (loader) loader.remove();
      window.parent.postMessage({
        source: 'zephyre-preview-error',
        category: 'runtime',
        crash: true,
        message: this.state.message,
        file: 'src/App.jsx',
        stack: [error && error.stack, info && info.componentStack].filter(Boolean).join('\\n')
      }, '*');
    } catch (e) {}
  }
  render() {
    if (this.state.hasError) {
      return React.createElement(
        'div',
        { style: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#09090b', color: '#fca5a5', fontFamily: 'system-ui, sans-serif', padding: '24px' } },
        React.createElement(
          'div',
          { style: { maxWidth: '520px', background: '#18181b', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '14px', padding: '20px' } },
          React.createElement('h3', { style: { fontWeight: 700, fontSize: '16px', marginBottom: '8px' } }, 'Application Render Error'),
          React.createElement('p', { style: { fontSize: '13px', color: '#a1a1aa', fontFamily: 'monospace', wordBreak: 'break-word' } }, this.state.message)
        )
      );
    }
    return this.props.children;
  }
}

function zephyreVerifyRenderedRoot(rootElement) {
  if (typeof window === 'undefined' || !rootElement) return;
  setTimeout(() => {
    try {
      var initLoader = document.getElementById('zephyre-initial-loader');
      if (initLoader) initLoader.remove();
      if (window.__zephyre_error_caught) return;

      var hasDom = rootElement.children.length > 0 || (rootElement.textContent || '').trim().length > 0;
      if (!hasDom) {
        var emptyMsg = 'Root component <App /> rendered empty content (missing JSX return or empty output).';
        window.__zephyre_last_error = emptyMsg;
        window.parent.postMessage({
          source: 'zephyre-preview-error',
          category: 'runtime',
          crash: true,
          message: emptyMsg,
          file: 'src/App.jsx',
          stack: emptyMsg
        }, '*');
        rootElement.innerHTML = '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#f87171;font-family:system-ui,sans-serif;padding:24px;"><div style="max-width:520px;background:#18181b;border:1px solid rgba(239,68,68,0.3);border-radius:14px;padding:20px;"><h3 style="font-weight:700;color:#fca5a5;margin:0 0 8px;font-size:16px;">Empty Application Output</h3><p style="font-size:13px;color:#a1a1aa;margin:0 0 14px;">The root App component returned no UI elements. Use Fix now in the workspace to restore the layout.</p><button onclick="location.reload()" style="padding:8px 14px;background:#f97316;color:#fff;border:none;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;">Reload Preview</button></div></div>';
        return;
      }

      window.__zephyre_mounted = true;
      window.parent.postMessage({ source: 'zephyre-preview-mounted' }, '*');
    } catch(e) {}
  }, 450);
}

if (import.meta.hot) {
  import.meta.hot.on('vite:error', (payload) => {
    try {
      const err = payload.err || {};
      const fullText = [
        err.plugin ? \`[plugin:\${err.plugin}]\` : '',
        err.id ? \`\${err.id}:\` : '',
        err.message,
        err.frame
      ].filter(Boolean).join('\\n');
      window.parent.postMessage({
        source: 'zephyre-preview-error',
        category: 'compile',
        message: err.message || 'Build error',
        file: err.id ? err.id.replace(/^.*\\/src\\//, 'src/').replace(/^.*\\/app\\//, '') : '',
        line: err.loc?.line,
        column: err.loc?.column,
        codeFrame: err.frame || '',
        stack: fullText
      }, '*');
    } catch (e) {}
  });

  import.meta.hot.on('vite:beforeUpdate', () => {
    try {
      window.parent.postMessage({ source: 'zephyre-preview-clear' }, '*');
    } catch (e) {}
  });
}
`.trim();

/**
 * Rewrites hardcoded localhost:3001 backend URLs in client source files to relative /api
 * paths so browser previews route cleanly through Vite's /api proxy.
 */
/**
 * True when a vite config has every setting the sandbox relies on; otherwise it
 * is replaced by STANDARD_VITE_CONFIG.
 */
export function isStandardCompatibleViteConfig(code: string): boolean {
    return (
        code.includes("allowedHosts: true") &&
        code.includes("usePolling") &&
        code.includes("clientPort: 443") &&
        code.includes("database.json") &&
        code.includes("@tailwindcss/vite") &&
        /['"]@['"]\s*:/.test(code)
    );
}

export function normalizeClientApiUrls(code: string): string {
    return code
        .replace(/https?:\/\/(?:localhost|127\.0\.0\.1):3001(?=\/api\b)/g, "")
        .replace(/(['"`])https?:\/\/(?:localhost|127\.0\.0\.1):3001\1/g, "$1$1");
}

/**
 * Detects whether a backend script uses CommonJS (require/module.exports/__dirname)
 * rather than ES module syntax.
 */
export function isCommonJsServerCode(code: string): boolean {
    // No two parts of this pattern can match the same spaces. The old one could take minutes on a long run of them.
    const hasEsm = /^[ \t]*(?:import\b(?!\s*\()|export\b)/m.test(code);
    const hasCjs = /\brequire\s*\(|\bmodule\.exports\b|\b__dirname\b|\b__filename\b/.test(code);
    return hasCjs && !hasEsm;
}

/**
 * Normalizes backend server code for port 3001, Node 20 sqlite shimming, and CJS vs ESM
 * execution compatibility under a `"type": "module"` Vite workspace.
 */
export function prepareBackendServerFiles(rawServerCode: string): {
    isCjs: boolean;
    files: Record<string, string>;
} {
    const portNormalized = rawServerCode
        .replace(/const\s+PORT\s*=\s*process\.env\.PORT\s*\|\|\s*\d+/g, "const PORT = process.env.BACKEND_PORT || 3001")
        .replace(/const\s+PORT\s*=\s*3000\b/g, "const PORT = 3001")
        .replace(/app\.listen\(\s*3000\s*,/g, "app.listen(3001,");

    const isCjs = isCommonJsServerCode(portNormalized);
    const files: Record<string, string> = {};

    if (isCjs) {
        files["sqlite-shim.cjs"] = SQLITE_SHIM_CJS_CODE;
        files["server.cjs"] = portNormalized.includes("node:sqlite")
            ? portNormalized.replace(/['"]node:sqlite['"]/g, "'./sqlite-shim.cjs'")
            : portNormalized;
        files["server.js"] = portNormalized;
    } else {
        files["sqlite-shim.js"] = SQLITE_SHIM_CODE;
        files["server.js"] = portNormalized.includes("node:sqlite")
            ? portNormalized.replace(/['"]node:sqlite['"]/g, "'./sqlite-shim.js'")
            : portNormalized;
    }

    return { isCjs, files };
}

/**
 * Starts the Node/Express backend on port 3001 with bounded exponential crash backoff
 * so persistent startup failures write clearly to `/tmp/backend.log` instead of spinning CPU.
 */
export function buildBackendSupervisorCommand(baseDir = "/home/user/app"): string {
    return `cd ${baseDir} && rm -f /tmp/backend-crash.flag && if [ -f server.cjs ] || [ -f server.js ]; then (nohup bash -c 'entry=$(if [ -f server.cjs ]; then echo server.cjs; else echo server.js; fi); fails=0; delay=1; while true; do start_ts=$(date +%s); env PORT=3001 BACKEND_PORT=3001 node "$entry" >> /tmp/backend.log 2>&1; rc=$?; elapsed=$(( $(date +%s) - start_ts )); if [ "$elapsed" -ge 10 ]; then fails=0; delay=1; else fails=$((fails + 1)); delay=$((delay < 16 ? delay * 2 : 16)); fi; if [ "$fails" -ge 5 ]; then echo "[BACKEND_CRASH_LIMIT] $entry crashed 5 times consecutively (last exit=$rc)." >> /tmp/backend.log; touch /tmp/backend-crash.flag; break; fi; sleep "$delay"; done' > /dev/null 2>&1 &); fi`;
}

export function buildViteSupervisorCommand(baseDir = "/home/user/app"): string {
    return `cd ${baseDir} && (nohup bash -c 'export NODE_OPTIONS="--max-old-space-size=384"; while true; do (./node_modules/.bin/vite --host 0.0.0.0 --port 3000 || npx --yes vite --host 0.0.0.0 --port 3000) >> /tmp/dev-server.log 2>&1; sleep 1; done' > /dev/null 2>&1 &)`;
}

export function buildPythonSupervisorCommand(baseDir = "/home/user/app"): string {
    return `cd ${baseDir} && touch /tmp/app.log; [ -f /tmp/zephyre-py-sup.pid ] && kill "$(cat /tmp/zephyre-py-sup.pid)" 2>/dev/null || true; rm -f /tmp/zephyre-py-sup.pid; (fuser -k 3000/tcp 2>/dev/null || true); pkill -f "python3 (main|app)\\.py" 2>/dev/null || true; if [ -f main.py ]; then (nohup bash -c 'echo $$ > /tmp/zephyre-py-sup.pid; while true; do python3 main.py >> /tmp/app.log 2>&1; sleep 1; done' > /dev/null 2>&1 &); elif [ -f app.py ]; then (nohup bash -c 'echo $$ > /tmp/zephyre-py-sup.pid; while true; do python3 app.py >> /tmp/app.log 2>&1; sleep 1; done' > /dev/null 2>&1 &); fi`;
}

/**
 * Shell check returning exit 0 only when every dependency in `package.json`
 * already exists under `node_modules/<pkg>`.
 */
export const NODE_MODULES_READY_CHECK_CMD =
    `node -e "const fs=require('fs'),p=JSON.parse(fs.readFileSync('package.json','utf8'));const deps=[...Object.keys(p.dependencies||{}),...Object.keys(p.devDependencies||{})];if(deps.some(d=>!fs.existsSync('node_modules/'+d)))process.exit(1);"`;

/**
 * Builds a fast synchronous install command for sandbox file syncs: skips npm
 * completely if every declared package already exists in `node_modules`.
 */
export function buildSyncNpmInstallCommand(
    baseDir = "/home/user/app",
    logFile = "/tmp/zephyre-npm-sync.log"
): string {
    return (
        `cd ${baseDir} && (${NODE_MODULES_READY_CHECK_CMD} 2>/dev/null` +
        ` || npm install --prefer-offline --no-audit --no-fund --legacy-peer-deps > ${logFile} 2>&1` +
        ` || npm install --no-audit --no-fund --force >> ${logFile} 2>&1` +
        ` || true)`
    );
}
