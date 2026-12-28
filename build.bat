@echo off
rem npm version major --no-git-tag-version
rem npm version minor --no-git-tag-version
rem npm version patch --no-git-tag-version
call npm run vscode:prepublish
call vsce package
call code --install-extension tintin-formatter-1.1.4.vsix
rem https://marketplace.visualstudio.com/manage/publishers/gaohei
rem https://github.com/GaoheiX/vscode-tintin-formatter
rem https://open-vsx.org/extension/Gaohei/tintin-formatter
rem https://open-vsx.org/user-settings/extensions/Gaohei/tintin-formatter
rem (npx) ovsx publish tintin-formatter-1.1.4.vsix -p YOUR_OPENVSX_TOKEN