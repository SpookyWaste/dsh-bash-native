/**
 * The Windows bash environment contract this plugin contributes to the system prompt.
 *
 * Two sentences: this is bash running natively on Windows, and which path spelling belongs where — POSIX
 * in shell commands, Windows form in harness tool arguments (issue #11: a `/c/...` `workdir` reaches the
 * spawn as the process's working directory, fails with ENOENT and names the engine rather than the argument).
 * The earlier shapes stated every measured deviation line by line — the drive-mount
 * and `/tmp` rewrites, descriptor and process-substitution boundaries, background-job and broken-pipe
 * behaviour, the toolchain inventory — and the owner's decision was that a section of that size is skimmed
 * rather than used. What is left is the part a model cannot derive at all: without the first sentence it
 * may write PowerShell or cmd (`%VAR%`, `$env:VAR`), and without the second it may pass POSIX paths to a
 * harness tool argument (which DSH hands to the spawn untouched) or Windows paths to a shell command, and
 * get a path that names nothing. Everything else is discoverable from the command's own error, and the
 * measurements behind the removed lines stay in `docs/research.md`.
 * @module dsh-bash-native/prompt
 */
/**
 * Render the environment contract.
 *
 * @returns the model-facing section text: two sentences, one per line.
 */
export function describeShellEnvironment() {
    return [
        "This session's `bash` tool is GNU bash 5.3-compatible, running natively on Windows; use bash syntax.",
        'Pass POSIX paths (`/c/Users/...`, `/tmp/...`) to shell commands, and Windows paths (`C:\\Users\\...`) to harness tool arguments such as `workdir` `read`.',
    ].join('\n');
}
