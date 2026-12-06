export { sanitizeSandboxPath } from "@/lib/security";
export { SQLITE_SHIM_CODE, SQLITE_SHIM_CJS_CODE } from "@/lib/sqlite-shim";
export {
    detectStack,
    STANDARD_VITE_CONFIG,
    ZEPHYRE_ERROR_BRIDGE_SCRIPT,
    ZEPHYRE_INITIAL_LOADER,
    ZEPHYRE_HMR_REPORTER_CODE,
    normalizeClientApiUrls,
    isCommonJsServerCode,
    prepareBackendServerFiles,
    buildBackendSupervisorCommand,
    buildViteSupervisorCommand,
    buildPythonSupervisorCommand,
} from "@/lib/e2b-scripts";
export {
    E2B_SANDBOX_TIMEOUT_MS,
    getE2bApiKey,
    pruneStaleSandboxes,
    createE2bSandbox,
    verifySandboxOwnership,
    connectE2bSandbox,
    pauseE2bSandbox,
    killE2bSandbox,
    deleteSandboxFiles,
    readSandboxBackendError,
    writeFilesToSandbox,
    ensureSandboxSwap,
    startSandboxApp,
} from "@/lib/e2b-client";
