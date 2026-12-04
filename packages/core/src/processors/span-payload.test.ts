import { describe, expect, it } from 'vitest';

import {
  summarizeActiveToolsForSpan,
  summarizeProcessorMessagesForSpan,
  summarizeProcessorModelForSpan,
  summarizeProcessorResultForSpan,
  summarizeProcessorToolsForSpan,
  summarizeToolChoiceForSpan,
} from './span-payload';

describe('processor span summaries', () => {
  it('summarizes models to the standard safe shape', () => {
    expect(
      summarizeProcessorModelForSpan({
        modelId: 'gpt-test',
        provider: 'openai',
        specificationVersion: 'v2',
        apiKey: 'secret',
      }),
    ).toEqual({
      modelId: 'gpt-test',
      provider: 'openai',
      specificationVersion: 'v2',
    });

    expect(
      summarizeProcessorModelForSpan({
        id: 'legacy-model',
        provider: 'anthropic',
        specificationVersion: 'v1',
      }),
    ).toEqual({
      modelId: 'legacy-model',
      provider: 'anthropic',
      specificationVersion: 'v1',
    });
  });

  it('summarizes tools and active tools with ids and names', () => {
    const tools = {
      weather: {
        id: 'weather-tool',
        name: 'Weather Tool',
        description: 'Checks the weather',
        client: { token: 'secret' },
      },
      search: {
        description: 'Searches the web',
      },
    };

    expect(summarizeProcessorToolsForSpan(tools)).toEqual([
      {
        id: 'weather-tool',
        name: 'Weather Tool',
        description: 'Checks the weather',
      },
      {
        id: 'search',
        name: 'search',
        description: 'Searches the web',
      },
    ]);

    expect(summarizeActiveToolsForSpan(['weather-tool', 'search'], tools)).toEqual([
      {
        id: 'weather-tool',
        name: 'Weather Tool',
      },
      {
        id: 'search',
        name: 'search',
      },
    ]);

    expect(summarizeActiveToolsForSpan(['weather', 'search'], tools)).toEqual([
      {
        id: 'weather-tool',
        name: 'Weather Tool',
      },
      {
        id: 'search',
        name: 'search',
      },
    ]);

    expect(summarizeProcessorToolsForSpan({})).toEqual([]);
    expect(summarizeActiveToolsForSpan([], tools)).toEqual([]);
  });

  it('normalizes toolChoice to a stable object shape', () => {
    const tools = {
      weather: {
        id: 'weather-tool',
        name: 'Weather Tool',
      },
    };

    expect(summarizeToolChoiceForSpan('auto', tools)).toEqual({ type: 'auto' });
    expect(summarizeToolChoiceForSpan({ type: 'tool', toolName: 'weather-tool' }, tools)).toEqual({
      type: 'tool',
      tool: {
        id: 'weather-tool',
        name: 'Weather Tool',
      },
    });
    expect(summarizeToolChoiceForSpan({ type: 'tool', toolName: 'weather' }, tools)).toEqual({
      type: 'tool',
      tool: {
        id: 'weather-tool',
        name: 'Weather Tool',
      },
    });
  });

  it('summarizes output results without carrying raw step arrays', () => {
    expect(
      summarizeProcessorResultForSpan({
        text: 'done',
        finishReason: 'stop',
        toolCalls: [{ toolName: 'weather' }],
        steps: [{ text: 'step 1' }, { text: 'step 2' }],
        providerOptions: { headers: { Authorization: 'Bearer secret' } },
      }),
    ).toEqual({
      text: 'done',
      finishReason: 'stop',
      toolCalls: [{ toolName: 'weather' }],
      stepCount: 2,
    });
  });
});

describe('processor message summaries', () => {
  const message = (role: string, text: string) => ({
    id: `${role}-${text.slice(0, 8)}`,
    role,
    createdAt: new Date(),
    content: { format: 2, parts: [{ type: 'text', text }] },
  });

  it('describes a conversation without carrying its contents', () => {
    const messages = Array.from({ length: 40 }, (_, index) =>
      message(index % 2 === 0 ? 'user' : 'assistant', `message ${index} `.padEnd(500, 'x')),
    );

    const summary = summarizeProcessorMessagesForSpan(messages);

    expect(summary).toMatchObject({ count: 40, roles: ['user', 'assistant'] });
    expect(summary?.latest).toHaveLength(201);
    // One bounded preview, not forty messages: this is what keeps hundreds of
    // processor spans from repeating the conversation.
    expect(JSON.stringify(summary).length).toBeLessThan(600);
    expect(JSON.stringify(messages).length).toBeGreaterThan(15_000);
  });

  it('previews the newest non-system message and names non-text parts', () => {
    const summary = summarizeProcessorMessagesForSpan([
      message('user', 'old question'),
      message('assistant', 'old answer'),
      {
        id: 'tool',
        role: 'tool',
        content: {
          format: 2,
          parts: [
            { type: 'text', text: 'tool output' },
            { type: 'tool-invocation', toolInvocation: { toolName: 'search' } },
            { type: 'image' },
          ],
        },
      },
      { id: 'system', role: 'system', content: { format: 2, parts: [{ type: 'text', text: 'hidden' }] } },
    ]);

    expect(summary?.latest).toBe('tool output [tool-call: search] [image]');
  });

  it('summarizes system messages separately when the phase records them', () => {
    const summary = summarizeProcessorMessagesForSpan(
      [message('user', 'hello')],
      [
        { __isCreatedSignal: true, type: 'user', contents: [{ type: 'text', text: 'skill catalog' }] },
        { __isCreatedSignal: true, type: 'user', contents: [{ type: 'text', text: 'workspace instructions' }] },
      ],
    );

    expect(summary).toMatchObject({
      count: 1,
      roles: ['user'],
      latest: 'hello',
      systemCount: 2,
      latestSystem: 'workspace instructions',
    });
  });

  it('returns undefined when a phase records no message list', () => {
    expect(summarizeProcessorMessagesForSpan(undefined)).toBeUndefined();
    expect(summarizeProcessorMessagesForSpan({ not: 'a list' })).toBeUndefined();
  });

  it('caps the role list for conversations with many roles', () => {
    const messages = Array.from({ length: 12 }, (_, index) => message(`role-${index}`, 'text'));

    expect(summarizeProcessorMessagesForSpan(messages)?.roles).toHaveLength(8);
  });
});
