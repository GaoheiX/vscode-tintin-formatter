# TinTin++ Formatter & Highlighter

This Visual Studio Code extension provides professional support for **TinTin++ (.tin)** files. It ensures your MUD scripts are readable, well-formatted, and easy to write.

## Features

* **Syntax Highlighting**: Full color support for commands, variables (`$val`), parameters (`%1`), and comments.
* **Automatic Formatting**: Clean up your code indentation and braces instantly.
* **Intelligent Brackets**: Matching for curly braces and parentheses.
* **Shortcut**: Press `Ctrl+Alt+L` or `Shift+Alt+F` to format your document on the fly.

## Formatting rules

The formatter never changes what a script does, only how it looks. It parses every
instruction and formats only the arguments that TinTin++ itself treats as commands:

* Command blocks (`#ALIAS`/`#ACTION`/`#EVENT`/`#FUNCTION`/`#MACRO`/`#TICKER`/`#DELAY` bodies,
  `#IF`/`#ELSEIF`/`#WHILE`/`#ELSE` branches, `#FOREACH`/`#LOOP`/`#PARSE` bodies, `#REGEXP`
  branches, `#SWITCH`/`#CASE`/`#DEFAULT` bodies, `#gts {...}` and `#5 {...}` blocks) are split
  one command per line, indented by two spaces, with a `;` after each command.
* Everything else is kept verbatim: patterns, conditions, variable values, `#FOREACH` and
  `#LIST` lists, `#SHOWME`/`#SEND` texts, `#NOP` comments, `@function{...}` and `${...}`
  references, and the arguments of your own aliases and MUD commands. So a list such as
  `#FOREACH {a;b;c}` never gets a trailing `;` (which would add an empty element), and a
  replacement like `#REPLACE {x} {_az } {}` keeps its trailing space.
* Known TinTin++ command names are upper-cased (`#var` -> `#VAR`); session names (`#gts`) and
  words inside comments are not touched.

Run the self-tests with `node test/formatter.test.js`; `node test/formatter.test.js --files
a.tin b.tin` checks real files for losslessness and idempotence.

## Installation

### From Marketplace (Recommended)
Simply search for **"TinTin++ Formatter"** in the VS Code Extensions view and click Install.

### Manual Installation (.vsix)
If you downloaded the extension from [GitHub](https://github.com/GaoheiX/vscode-tintin-formatter):

1.  Open **VS Code**.
2.  Go to the **Extensions view** (`Ctrl+Shift+X`).
3.  Click the `...` (More Actions) at the top right and select **Install from VSIX...**.
4.  Select the `.vsix` file.

**Or via command line:**
code --install-extension tintin-formatter-1.1.4.vsix

## Support & Contribution
If you find this project useful and would like to support its development, you can contribute via PayPal: https://paypal.me/gaohei

© 2026 gaohei@gmail.com