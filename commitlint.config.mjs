// Names alone are not enough: a person can be called Claude, so a trailer needs the tool's address or product name.
const TOOL_TRAILER =
  /^(co-authored-by:\s*(.*@(anthropic|openai|cursor)\.com\b|(github )?copilot\b|(openai )?codex(\[bot\])?\s*<|cursor( agent)?\s*<|gemini-code-assist|claude (code|opus|sonnet|haiku|fable))|claude-session:)/im;
const GENERATED_LINE = /^(🤖\s*)?generated (with|by)\b.*\b(claude|copilot|codex|cursor|gemini)/imu;

/** The message as git stores it, without the diff `git commit -v` appends or comment lines. */
const messageOf = raw => raw.split(/^[#;] -+ >8 -+$/m)[0].replace(/^#.*$/gm, '');

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [
    {
      rules: {
        'no-ai-attribution': ({ raw }) => {
          const message = messageOf(raw ?? '');
          return [
            !TOOL_TRAILER.test(message) && !GENERATED_LINE.test(message),
            'remove the AI tool attribution from the commit message',
          ];
        },
      },
    },
  ],
  rules: { 'no-ai-attribution': [2, 'always'] },
};
