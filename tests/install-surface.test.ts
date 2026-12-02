import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { runCli } from './harness.js';
import { startMcp, type McpClient } from './mcp-client.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readme = readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
const skillPath = path.join(repoRoot, '.agents', 'skills', 'blueprint', 'SKILL.md');
const skill = readFileSync(skillPath, 'utf8');

describe('install surface', () => {
  it('documents the Node range and both package entry points', () => {
    expect(readme).toContain('^22.18 || ^24.11 || >=26');
    expect(readme).toContain('npx @simonteague6/blueprint serve');
    expect(readme).toContain('npm i -g @simonteague6/blueprint');
    expect(readme).toContain('blueprint mcp');
  });

  it('documents one registration path per client using the shared stdio entry point', () => {
    expect(readme).toContain('opencode mcp add');
    expect(readme).toContain('claude mcp add --scope user blueprint -- blueprint mcp');
    expect(readme).toContain('claude_desktop_config.json');
    expect(readme).toContain('codex mcp add blueprint -- blueprint mcp');
  });

  it('ships the companion skill at the path the README tells learners to copy', () => {
    expect(readme).toContain('.agents/skills/blueprint/SKILL.md');
    expect(readme).toContain('~/.claude/skills/blueprint/');

    const frontmatter = skill.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    expect(frontmatter, 'SKILL.md must open with YAML frontmatter').not.toBeNull();
    const fields = Object.fromEntries(
      frontmatter![1]!
        .split(/\r?\n/)
        .map((line) => line.match(/^(\w+):\s*(.+)$/))
        .filter((match) => match !== null)
        .map((match) => [match![1], match![2]!.trim()]),
    );
    expect(fields.name).toBe('blueprint');
    expect(fields.description).toBe(
      'Use when the learner mentions Blueprint, or wants to capture, plan, or track their learning — a course, a goal, or what they know.',
    );

    // Thin router only: the generated CLI manual owns behavioural rules.
    expect(skill).toContain('blueprint --skill');
    expect(skill).toContain('npm install -g @simonteague6/blueprint');
    expect(skill).not.toContain('take precedence');
    expect(skill).not.toContain('blueprint_status');
  });

  it('documents the skills.sh install with the manual copy fallback and CLI bootstrap', () => {
    const skillSection = readme.slice(
      readme.indexOf('## Install the companion skill'),
      readme.indexOf('## Smoke test'),
    );
    expect(skillSection).toContain('npx skills add simonteague6/blueprint');
    expect(skillSection).toContain('npm install -g @simonteague6/blueprint');
    expect(skillSection).toContain('.agents/skills/blueprint/SKILL.md');
    expect(skillSection).toContain('~/.agents/skills/blueprint/');
    expect(skillSection).toContain('cp -R .agents/skills/blueprint ~/.agents/skills/blueprint');
    expect(skillSection).toContain('~/.claude/skills/blueprint/');
    expect(skillSection).toContain('cp -R .agents/skills/blueprint ~/.claude/skills/blueprint');
    expect(skillSection).toContain(
      'ln -s "$PWD/.agents/skills/blueprint" ~/.claude/skills/blueprint',
    );
    expect(readme).not.toContain('blueprint install-skill');
  });

  it('keeps the smoke test on the automated handshake anchor', () => {
    const smoke = readme.slice(readme.indexOf('## Smoke test'), readme.indexOf('## Consent'));
    expect(smoke).toContain('opencode mcp list');
    expect(smoke).toContain('claude mcp list');
    expect(smoke).toContain('codex mcp list');
    expect(smoke).toContain('get_overview');
    expect(smoke).toContain('tests/install-surface.test.ts');
    expect(smoke).not.toContain('blueprint_status');
    expect(smoke).not.toContain('start_session');
    expect(readme).not.toContain('blueprint_status');
    expect(readme).not.toContain('start_session');
  });

  it('completes a real MCP handshake through the command clients register', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-install-'));
    let client: McpClient | undefined;
    try {
      client = startMcp(dataDir);
      const init = await client.initialize();
      expect(init.result).toMatchObject({ protocolVersion: '2025-11-25' });

      const tools = await client.listTools();
      const toolNames = (tools.result as { tools: Array<{ name: string }> }).tools.map(
        (tool) => tool.name,
      );
      expect(toolNames).toContain('get_overview');

      const prompts = await client.listPrompts();
      expect(prompts.error).toBeDefined();
    } finally {
      client?.kill();
      await client?.waitForExit(5_000).catch(() => undefined);
      await runCli(['stop', '--data-dir', dataDir]).catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
