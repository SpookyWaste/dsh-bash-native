/**
 * The private OSC marker an interactive shell emits before every prompt.
 *
 * The shell startup file appends it to `PROMPT_COMMAND`, and the Windows terminal readiness tap looks
 * for the same bytes in terminal output. The sequence is not a standard terminal feature, so terminal
 * emulators ignore it and it never occupies screen cells.
 * @module dsh-bash-native/prompt-marker
 */
/** OSC 6973 with the payload `dsh-bash-native-ready`, terminated by BEL. */
export declare const PROMPT_MARKER = "\u001B]6973;dsh-bash-native-ready\u0007";
/**
 * The startup-file line that appends the prompt marker to any existing `PROMPT_COMMAND`.
 *
 * A persistent shell can inherit a prompt command from its environment (the harness's own line-oriented
 * backend installs one), so the line appends rather than replaces it. The assignment stays one shell
 * word, and the expansion is embedded in the assignment so a previous value containing spaces or
 * separators remains a valid command sequence.
 */
export declare const PROMPT_COMMAND_MARKER = "PROMPT_COMMAND=\"${PROMPT_COMMAND:+$PROMPT_COMMAND; }printf '\\033]6973;dsh-bash-native-ready\\007'\"";
