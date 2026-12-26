const AI_ATTRIBUTION =
  /^\s*(co-authored-by:.*\b(claude|anthropic|copilot|codex|openai|cursor|gemini)\b|claude-session:|(🤖\s*)?generated (with|by)\b.*\b(claude|copilot|codex|cursor|gemini))/im;

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [
    {
      rules: {
        'no-ai-attribution': ({ raw }) => [
          !AI_ATTRIBUTION.test(raw ?? ''),
          'remove the AI tool attribution from the commit message',
        ],
      },
    },
  ],
  rules: { 'no-ai-attribution': [2, 'always'] },
};
