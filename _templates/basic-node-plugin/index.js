#!/usr/bin/env node

process.stdin.setEncoding('utf8');

let input = '';
process.stdin.on('data', (chunk) => {
  input += chunk;
});

process.stdin.on('end', () => {
  const textMatch = input.match(/text:「始」([\s\S]*?)「末」/);
  const commandMatch = input.match(/command:「始」([\s\S]*?)「末」/);

  const command = commandMatch ? commandMatch[1].trim() : '';
  const text = textMatch ? textMatch[1].trim() : '';

  if (command !== 'echo_text') {
    process.stdout.write(JSON.stringify({
      success: false,
      error: 'Unsupported command',
      receivedCommand: command || null
    }, null, 2));
    return;
  }

  process.stdout.write(JSON.stringify({
    success: true,
    plugin: 'ExampleEchoPlugin',
    command: 'echo_text',
    data: {
      text,
      length: text.length,
      timestamp: new Date().toISOString()
    }
  }, null, 2));
});