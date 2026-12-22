# claude-any-model

Runs Claude Code on Gemini, on OpenAI compatible services and on local models. Claude Code itself is not changed.

## How it works

`claude-any` starts a small proxy on `127.0.0.1` and opens Claude Code with that address in place of Anthropic's.

1. Claude Code sends its request to the proxy, in the Claude Messages format.
2. The proxy adds the key of the service and, when needed, translates the request to the OpenAI chat format.
3. The answer is translated back, as a live stream, including tool calls.

A service that already speaks the Claude Messages format, such as `llama-server`, is found by asking it and is not translated. Tools such as reading files and running commands belong to Claude Code, so they work the same with every model that supports tool calls.

## Use

Needs [Bun](https://bun.sh) 1.4 or later and the `claude` command.

```sh
bun install
bun link

GEMINI_API_KEY=... claude-any gemini --list
GEMINI_API_KEY=... claude-any gemini --model gemini-3.5-flash-lite

OPENAI_API_KEY=... claude-any openai --base-url http://127.0.0.1:8080/v1 --model my-model --context 196608
```

Everything after `--` goes to Claude Code: `claude-any gemini --model gemini-2.5-flash -- -p "explain this folder"`.

| Option       | Meaning                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| `--model`    | The model to run. May be left out when the service has only one.                          |
| `--base-url` | Address of an OpenAI compatible service, up to `/v1`. Plain http only on a local network. |
| `--context`  | Context size in tokens, needed when the service does not report it.                       |
| `--list`     | Lists the models and exits.                                                               |

## Safety

- The key stays in the proxy. It is removed from the environment of Claude Code and hidden in error messages.
- The proxy listens only on this computer and accepts only a random token made for each run.
- Auto mode is turned off, because its reviewer would be the same outside model. Claude Code asks for permission instead.
- What the model reads is sent to the service you choose, including your `CLAUDE.md` and memory files.

## Limits

- Anthropic does not support running Claude Code on other models. An update may break this.
- PDF documents are replaced with a note. Images are too, when the model cannot read them.
- The thinking text of translated models is not shown, and token counts before a request are estimates.
- The cost shown by Claude Code is not the price of the service.
- Slow local models need patience: the first request carries all of Claude Code's tool descriptions.

## Code

| File                          | What it does                                           |
| ----------------------------- | ------------------------------------------------------ |
| `src/cli.ts`                  | Reads the options and starts the proxy and Claude Code |
| `src/launch.ts`               | Environment and settings of the Claude Code session    |
| `src/service.ts`              | Lists models and finds which format a service speaks   |
| `src/proxy.ts`                | Receives, forwards and answers requests                |
| `src/translate/request.ts`    | Claude request to OpenAI chat request                  |
| `src/translate/response.ts`   | Whole answers and errors back to the Claude format     |
| `src/translate/stream.ts`     | Streamed answers back to the Claude format             |
| `src/translate/signatures.ts` | Keeps the signatures Gemini wants back with tool calls |
| `src/keepalive.ts`            | Keeps the connection open while a slow model thinks    |
| `src/images.ts`               | Retries without images when a model cannot read them   |

`bun run check` runs the format check, the type check and the tests.
