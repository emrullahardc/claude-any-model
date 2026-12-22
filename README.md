# claude-any-model

Runs Claude Code on Gemini, on OpenAI compatible services and on local models. Claude Code itself is not changed: you use the same screen, the same commands and the same tools, but another model answers.

You need no Claude account for this. You need a key for the service you want to use, or a model server on your own network.

**Contents:** [Words used here](#words-used-here) · [Install](#install) · [First run with Gemini](#first-run-with-gemini) · [Local models](#local-models) · [OpenAI and other services](#openai-and-other-services) · [Daily use](#daily-use) · [Options](#options) · [Problems and fixes](#problems-and-fixes) · [Update and remove](#update-and-remove) · [Safety](#safety) · [Limits](#limits) · [How it works](#how-it-works) · [Working on the code](#working-on-the-code)

## Words used here

| Word        | Meaning                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| Terminal    | The window where you type commands. On a Mac: press Cmd + Space, type `Terminal`, press Enter.                      |
| Claude Code | Anthropic's coding assistant that runs in the terminal. Its command is `claude`.                                    |
| Model       | The AI that writes the answers, such as `gemini-3.5-flash-lite`.                                                    |
| Service     | The place where the model runs: Google, OpenAI, or a server on your own network.                                    |
| Key         | A secret text that tells the service who you are. Usage is billed to its owner, so treat it like a password.        |
| Token       | A piece of text, a little shorter than a word. Services count and bill in tokens.                                   |
| Context     | How many tokens the model can keep in view at once: your messages, the files it read and its own answers, together. |
| `PATH`      | The list of folders where the terminal looks for commands.                                                          |

## Install

Tested on macOS. Linux should work the same way. Windows has not been tried.

Type the commands one block at a time and compare the result before you go on.

### 1. Check Git

```sh
git --version
```

You should see a version number. If a Mac offers to install the developer tools, accept, wait until it finishes and run the command again.

### 2. Install Bun

[Bun](https://bun.sh) is the program that runs this tool. Version 1.4 or later is needed.

```sh
curl -fsSL https://bun.sh/install | bash
```

Close the terminal, open a new one and check:

```sh
bun --version
```

### 3. Install Claude Code

Skip this if `claude --version` already prints a version.

```sh
curl -fsSL https://claude.ai/install.sh | bash
```

Open a new terminal and check:

```sh
claude --version
```

You do not have to sign in to Claude. There is no need to run `claude` on its own now.

### 4. Download this project

The repository is private, so your GitHub account must have been given access, and this computer must be signed in to GitHub. If you use the [GitHub CLI](https://cli.github.com), `gh auth login` does the sign-in.

Choose a folder where the project can stay. The command you install in the next step points to this folder, so it stops working if you move or delete it.

```sh
cd ~
git clone https://github.com/emrullahardc/claude-any-model.git
cd claude-any-model
```

### 5. Install the command

Inside the `claude-any-model` folder:

```sh
bun install
bun link
```

`bun link` should print `Success! Registered "claude-any-model"`. It also prints advice about using it in another project; ignore that part.

### 6. Check the command

```sh
claude-any --help
```

You should see a text that starts with `usage: claude-any <gemini|openai>`. If you see `command not found`, go to [Problems and fixes](#problems-and-fixes).

## First run with Gemini

### 1. Get a key

Open [Google AI Studio](https://aistudio.google.com/apikey), sign in with a Google account and create an API key. Copy it. Google decides what is free and what is paid; look at the limits and prices there before heavy use.

### 2. Give the key to the terminal

Run this, paste the key and press Enter. Nothing appears while you paste; that is intended.

```sh
read -rs GEMINI_API_KEY && export GEMINI_API_KEY
```

The key now lives only in this terminal window. In a new window you do this step again. Do not write the key into a project file, a chat or a screenshot.

### 3. See the models

```sh
claude-any gemini --list
```

Each line is a model name, followed by its context size in tokens. If you see the list, the key works:

```text
gemini-2.5-pro          1048576
gemini-2.5-flash        1048576
...
```

### 4. Try it in an empty folder

```sh
mkdir -p ~/claude-any-test
cd ~/claude-any-test
claude-any gemini --model gemini-3.5-flash-lite
```

If that model is no longer in your list, use another name from it.

The first time, Claude Code asks a few things:

1. **Text style:** press Enter.
2. **Security notes:** read them and press Enter.
3. **Trust this folder?** The selected answer is **No, exit**. Press the down arrow to choose **Yes, I trust this folder**, then press Enter. Say yes only to folders whose content you know.

Now look at the top of the screen. It must show the name of the model you chose:

```text
Claude Code v2.1.355
gemini-3.5-flash-lite · API Usage Billing
```

### 5. Give it a small job

Type this and press Enter:

```text
Create hello.txt with the word hi in it
```

Claude Code shows the file and asks `Do you want to create hello.txt?`. Choose **Yes**. When it is done, type `/exit` and check the file:

```sh
cat hello.txt
```

If it prints `hi`, everything works. To use the tool on real work, go to your project's folder with `cd` and start it there.

## Local models

A local model runs on your own computer or on a machine in your network, so no key may be needed. You need the address of the server, and the address must end with `/v1`.

First list the models:

```sh
claude-any openai --base-url http://127.0.0.1:8080/v1 --list
```

Then start one. If the server has only one model, `--model` can be left out:

```sh
claude-any openai --base-url http://127.0.0.1:8080/v1 --model my-model
```

If the server wants a key, give it first:

```sh
read -rs OPENAI_API_KEY && export OPENAI_API_KEY
```

The variable is called `OPENAI_API_KEY` for every service of this kind, even when the service has nothing to do with OpenAI. If your terminal holds a real OpenAI key, remove it with `unset OPENAI_API_KEY` before you connect to another server, because it would be sent there.

Things to know:

- **`127.0.0.1` means this computer.** For a server on another machine, write that machine's IP address.
- **Plain `http` works only with `localhost` or a private IP address:** `10.x`, `172.16.x` to `172.31.x`, `192.168.x`, or a Tailscale address (`100.64.x` to `100.127.x`). Names such as `my-server.local` are refused with `http`; use the IP address. Everything else needs `https`.
- **Context size.** If `--list` shows no number beside the model, add `--context` with the size the server was started with, for example `--context 65536`. Do not write a bigger number than the real one; long conversations would then fail.
- **The model must support tool calls.** Without them it can talk, but it cannot read files or run commands.
- **Be patient.** The first request carries all of Claude Code's tool descriptions. On a slow machine a small job can take minutes; one file-reading test on a local 35B model took about 5 minutes, while Gemini took seconds.

If you do not have a server yet, [llama.cpp](https://github.com/ggml-org/llama.cpp) can run one. Replace the file name with your own model file:

```sh
llama-server -m my-model.gguf -c 65536 --port 8080
```

Here `-c` is the context size. Leave this terminal open and start `claude-any` in another one.

## OpenAI and other services

For OpenAI itself, leave out `--base-url`. OpenAI does not report context sizes, so `--context` is needed; find the number on the model's page in OpenAI's documentation.

```sh
read -rs OPENAI_API_KEY && export OPENAI_API_KEY
claude-any openai --list
claude-any openai --model MODEL_NAME --context CONTEXT_SIZE
```

OpenAI's own service has not been tried with this tool yet. The same request format has been tested automatically.

For another OpenAI compatible service, add its address: `--base-url https://example.com/v1`.

## Daily use

Start it in the folder of your project. Everything after `--` goes to Claude Code unchanged.

| I want to                             | Command                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------ |
| Open the chat screen                  | `claude-any gemini --model gemini-2.5-flash`                             |
| Ask one question and get the answer   | `claude-any gemini --model gemini-2.5-flash -- -p "explain this folder"` |
| Continue the last chat in this folder | `claude-any gemini --model gemini-2.5-flash -- --continue`               |
| Return to a certain chat              | `claude-any gemini --model gemini-2.5-flash -- --resume SESSION_ID`      |
| Leave                                 | type `/exit`                                                             |

When you leave, Claude Code suggests `claude --resume ...`. That command opens the chat with **normal Claude**, not with your model. To stay on your model, use the `--resume` line from the table.

Plain `claude` keeps working as before. `claude-any` changes only the session it starts.

To avoid typing the long command, add a short name to `~/.zshrc` (macOS) or `~/.bashrc` (most Linux systems), then open a new terminal:

```sh
alias gclaude='claude-any gemini --model gemini-2.5-flash'
```

## Options

| Option       | Meaning                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| `--model`    | The model to run. May be left out when the service has only one.                          |
| `--base-url` | Address of an OpenAI compatible service, up to `/v1`. Plain http only on a local network. |
| `--context`  | Context size in tokens, needed when the service does not report it.                       |
| `--list`     | Lists the models and exits.                                                               |
| `--help`     | Shows the short help.                                                                     |

`--settings` cannot be passed to Claude Code, because `claude-any` uses it itself.

| Variable         | Used for                                                       |
| ---------------- | -------------------------------------------------------------- |
| `GEMINI_API_KEY` | `claude-any gemini`, always needed                             |
| `OPENAI_API_KEY` | `claude-any openai`, not needed for a server that wants no key |

## Problems and fixes

### Installing

**`command not found: bun` or `command not found: claude`**
Open a new terminal and try again. If it stays, repeat that install step and read its last lines; the installer says what to add to `PATH`.

**`command not found: claude-any`**
The folder where Bun puts commands is not in your `PATH`. This is common when Bun was installed with Homebrew. On macOS:

```sh
echo 'export PATH="$HOME/.bun/bin:$PATH"' >> ~/.zshrc
```

On Linux with bash, write `~/.bashrc` instead of `~/.zshrc`. Open a new terminal. If it still fails, run `bun pm bin -g`; it prints the folder that must be in `PATH`. Also make sure you ran `bun link` and did not move the project folder.

**`Repository not found` while cloning**
Your GitHub account has no access, or this computer is signed in with another account. Ask the owner for access.

**`Executable not found in $PATH: "claude"`**
Claude Code is not installed. Do step 3 of [Install](#install).

### Starting

| Message                                                                  | What to do                                                                                                                        |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `GEMINI_API_KEY is not set`                                              | Give the key in this same terminal window. Every new window needs it again.                                                       |
| `the service rejected the key`                                           | The key is wrong, incomplete or deleted. Copy it again, without spaces.                                                           |
| `the service could not be reached`                                       | Check the internet connection. For a local server: is it running, has the model finished loading, are the address and port right? |
| `--base-url must be https, or http on a local network address`           | Use `https`, or the private IP address of the machine instead of its name.                                                        |
| `the model list could not be read (status 404)`                          | The address is probably missing `/v1` at the end.                                                                                 |
| `the service lists no usable model`                                      | The server is running but offers no model. Load one there.                                                                        |
| `choose a model with --model; see --list`                                | The service has more than one model. Pick one from `--list`.                                                                      |
| `the service has no model named ...`                                     | Copy the name exactly as `--list` shows it.                                                                                       |
| `the service does not report the context size of this model`             | Add `--context`, for example `--context 65536`.                                                                                   |
| `the service speaks neither Claude messages nor OpenAI chat completions` | The address belongs to something else, or the service is not compatible.                                                          |
| `Claude Code didn't start because this folder isn't trusted`             | Start again and choose **Yes, I trust this folder** with the down arrow.                                                          |

### While working

**It waits for a long time.** With a local model this is usually normal. Look at the server's own window: if it is busy, wait.

**`429`, `quota` or `rate limit`.** You used up what the service allows for now. Wait, choose another model, or check your plan with the service.

**The conversation is too long.** Type `/compact` to shorten it or `/clear` to start fresh. If it happens early, the number in `--context` is probably bigger than the real one.

**The model says it will do something but does nothing, or uses tools wrongly.** The model is too weak for this work or does not support tool calls. Try a bigger one.

**`unrecognized_model` appears in the output.** Harmless. Claude Code only says that it does not know this model's name.

**Asking for help.** Send the command you typed, the full message, and the output of `bun --version` and `claude --version`. Never send the key.

## Update and remove

Update, inside the project folder:

```sh
git pull
bun install
```

Remove, inside the project folder:

```sh
bun unlink
```

After that you can delete the folder. Bun and Claude Code stay installed.

## Safety

- The key stays in the proxy, the small helper program described below. It is removed from the environment of Claude Code and hidden in error messages.
- The proxy listens only on this computer and accepts only a random token made for each run. It stops when Claude Code closes.
- Auto mode is turned off, because its reviewer would be the same outside model. Claude Code asks for permission instead. Read each question before you say yes, above all for commands that delete or send something.
- What the model reads is sent to the service you choose, including your `CLAUDE.md` and memory files. Do not open a folder with customer data or passwords on an outside service unless you are allowed to share it.

## Limits

- Anthropic does not support running Claude Code on other models. An update may break this.
- PDF documents are replaced with a note. Images are too, when the model cannot read them.
- The thinking text of translated models is not shown, and token counts before a request are estimates.
- The cost shown by Claude Code is not the price of the service. Look at the service's own billing page.

## How it works

`claude-any` starts a small proxy on `127.0.0.1` and opens Claude Code with that address in place of Anthropic's. A proxy is a program that stands between two others and passes messages on.

```text
Claude Code  ->  proxy on this computer  ->  Gemini, OpenAI or a local model
             <-                          <-
```

1. Claude Code sends its request to the proxy, in the Claude Messages format.
2. The proxy adds the key of the service and, when needed, translates the request to the OpenAI chat format.
3. The answer is translated back, as a live stream, including tool calls.

A service that already speaks the Claude Messages format, such as `llama-server`, is found by asking it and is not translated. Tools such as reading files and running commands belong to Claude Code and run on your computer, so they work the same with every model that supports tool calls.

## Working on the code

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

Before you commit a change:

```sh
bun run format
bun run check
```

`bun run check` runs the format check, the type check and the tests. It takes a few seconds, needs no key and contacts no service. The last lines should say `0 fail`.
