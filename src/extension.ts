import * as vscode from 'vscode';

/* --- A formázó függvények --- */

/*
 * Alapelv (2026-12-28 óta): a formázó UTASÍTÁSOKAT dolgoz fel, nem nyers
 * kapcsos zárójeleket. Minden utasításnak megnézi a parancsszavát, és csak
 * azokat az argumentumokat formázza parancsblokként (tördelés, behúzás,
 * pontosvessző), amelyek a TinTin++ szerint tényleg parancsokat tartalmaznak
 * (pl. #IF 2-3. arg, #ALIAS/#ACTION 2. arg, #FOREACH 3. arg). Minden más
 * argumentum - minták, listák, változóértékek, #NOP szövegek, ismeretlen
 * (felhasználói) aliasok argumentumai - szó szerint megmarad. Így a formázó
 * nem változtathat jelentést:
 *  - a #FOREACH {a;b;c} lista nem kap záró pontosvesszőt (az üres elemet adna),
 *  - a #REPLACE {x} {_az } {} záró szóköze megmarad,
 *  - a #NOP szövegében szereplő "#ACTION" szó nem indít parancsformázást.
 */

type Token = {
  kind: 'word' | 'block';
  start: number;   // kezdőindex a feldolgozott szövegben
  end: number;     // záróindex (kizárólagos)
  text: string;    // a token eredeti szövege (blokknál a kapcsos zárójelekkel)
  content?: string; // blokk belseje (kapcsos zárójelek nélkül)
};

// Mely argumentumpozíciók (0-tól, a parancsszó utáni) tartalmaznak PARANCSOKAT.
const COMMAND_BLOCK_ARGS: { [name: string]: number[] } = {
  action: [1],
  alias: [1],
  all: [0],
  button: [1],
  case: [1],
  default: [0],
  delay: [1],
  else: [0],
  elseif: [1],
  event: [1],
  foreach: [2],
  function: [1],
  if: [1, 2],
  loop: [3],
  macro: [1],
  parse: [2],
  regexp: [2, 3],
  switch: [1],
  ticker: [1],
  while: [1]
};

// Ismert TinTin++ parancsok, amelyeknek minden argumentuma ADAT (szó szerint marad).
const DATA_COMMANDS: string[] = [
  'bell', 'break', 'buffer', 'cat', 'chat', 'class', 'commands', 'config', 'continue', 'cr',
  'cursor', 'daemon', 'debug', 'dictionary', 'draw', 'echo', 'edit', 'end', 'format', 'gag',
  'grep', 'help', 'highlight', 'history', 'ignore', 'info', 'kill', 'list', 'local', 'log',
  'map', 'math', 'message', 'mouse', 'nop', 'path', 'pathdir', 'port', 'prompt', 'read',
  'replace', 'return', 'run', 'scan', 'screen', 'script', 'send', 'session', 'showme', 'snoop',
  'split', 'ssl', 'substitute', 'system', 'tab', 'textin', 'unaction', 'unalias', 'unbutton',
  'undelay', 'unevent', 'unfunction', 'ungag', 'unhighlight', 'unmacro', 'unpathdir',
  'unprompt', 'unsubstitute', 'unticker', 'unvariable', 'variable', 'write', 'zap'
];

// A #LINE alparancsai: melyik argumentum a parancsblokk (a #LINE utáni opciószó után számolva)
const LINE_DATA_OPTIONS: string[] = ['log', 'logverbatim'];
const LINE_SECOND_COMMAND_OPTIONS: string[] = ['capture', 'logmode', 'multishot', 'substitute'];

function allKnownCommands(): string[] {
  const names: string[] = [];
  for (const k in COMMAND_BLOCK_ARGS) { names.push(k); }
  for (const d of DATA_COMMANDS) { names.push(d); }
  names.push('line');
  return names;
}

const KNOWN_COMMANDS: string[] = allKnownCommands();

function extractBlock(str: string, start: number): { block: string, end: number } | null {
  if (str[start] !== '{') return null;
  let level = 0;
  let i = start;
  while (i < str.length) {
    if (str[i] === '{') {
      level++;
    } else if (str[i] === '}') {
      level--;
      if (level === 0) {
        return { block: str.substring(start + 1, i), end: i };
      }
    }
    i++;
  }
  return null;
}

// Felső szintű (kapcsos zárójelen kívüli) pontosvesszők mentén darabol.
// Az üres darabokat is megtartja (a ;; üres parancsot jelent a TinTin-ben).
function splitTopLevel(str: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let level = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    if (char === '{') {
      level++;
      current += char;
    } else if (char === '}') {
      if (level > 0) level--;
      current += char;
    } else if (char === delimiter && level === 0) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

// Egy szót olvas be: whitespace-ig tart, a benne lévő kapcsos blokkokat
// (pl. @word{{%0};1}, ${%1}) egyben átugorja. -1, ha a zárójelezés hibás.
function scanWord(s: string, i: number): number {
  while (i < s.length && !/\s/.test(s[i])) {
    if (s[i] === '{') {
      const ext = extractBlock(s, i);
      if (!ext) return -1;
      i = ext.end + 1;
    } else {
      i++;
    }
  }
  return i;
}

// Egy utasítást tokenekre bont: szavak és {blokk}-ok. null, ha a zárójelezés hibás.
function tokenize(s: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    const start = i;
    if (s[i] === '{') {
      const ext = extractBlock(s, i);
      if (!ext) return null;
      i = ext.end + 1;
      if (i < s.length && !/\s/.test(s[i]) && s[i] !== '{') {
        // {blokk}szöveg - nyers szóként kezeljük
        i = scanWord(s, i);
        if (i < 0) return null;
        tokens.push({ kind: 'word', start: start, end: i, text: s.substring(start, i) });
      } else {
        tokens.push({ kind: 'block', start: start, end: i, text: s.substring(start, i), content: ext.block });
      }
      continue;
    }
    i = scanWord(s, i);
    if (i < 0) return null;
    tokens.push({ kind: 'word', start: start, end: i, text: s.substring(start, i) });
  }
  return tokens;
}

type CommandSpec = {
  display: string;      // a kiírandó parancsszó (ismert parancsnál nagybetűs)
  commandArgs: number[]; // parancsblokk-pozíciók
};

// Parancsnév feloldása: pontos egyezés, vagy legalább 3 betűs EGYÉRTELMŰ rövidítés.
function resolveCommandName(lower: string): string | null {
  if (KNOWN_COMMANDS.indexOf(lower) !== -1) return lower;
  if (lower.length < 3) return null;
  const candidates = KNOWN_COMMANDS.filter(name => name.indexOf(lower) === 0);
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) return '';   // többértelmű rövidítés: ismert, de adatként kezeljük
  return null;
}

function classifyCommand(tokens: Token[]): CommandSpec {
  const word = tokens[0].text;
  if (word[0] !== '#' || word.length < 2) {
    // felhasználói alias vagy MUD-parancs: minden argumentum adat
    return { display: word, commandArgs: [] };
  }
  const name = word.substring(1);
  if (/^\d+$/.test(name)) {
    // #0 / #1 / #5 ... ismétlésszám: a folytatás parancs
    return { display: word, commandArgs: [0] };
  }
  const lower = name.toLowerCase();
  if (lower === 'gts') {
    return { display: word, commandArgs: [0] };
  }
  const resolved = resolveCommandName(lower);
  if (resolved === null) {
    // ismeretlen #szó: munkamenet-név (#ev {...}) - a folytatás parancs
    return { display: word, commandArgs: [0] };
  }
  const display = '#' + name.toUpperCase();
  if (resolved === '') {
    return { display: display, commandArgs: [] };
  }
  if (resolved === 'line') {
    if (tokens.length < 2 || tokens[1].kind !== 'word') {
      return { display: display, commandArgs: [] };
    }
    const option = tokens[1].text.toLowerCase();
    if (LINE_DATA_OPTIONS.indexOf(option) !== -1) return { display: display, commandArgs: [] };
    if (LINE_SECOND_COMMAND_OPTIONS.indexOf(option) !== -1) return { display: display, commandArgs: [2] };
    return { display: display, commandArgs: [1] };
  }
  const args = COMMAND_BLOCK_ARGS[resolved];
  return { display: display, commandArgs: args ? args : [] };
}

// Egy utasítás formázása. indent = annak a sornak a behúzási szintje, amelyen az utasítás áll.
function formatInstruction(text: string, indent: number): string {
  const core = text.trim();
  if (core === '') return '';
  const tokens = tokenize(core);
  if (tokens === null || tokens.length === 0 || tokens[0].kind !== 'word') {
    return core;   // hibás zárójelezés vagy szokatlan szerkezet: szó szerint
  }
  const spec = classifyCommand(tokens);
  let out = spec.display;
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    const argIndex = i - 1;
    const gap = core.substring(tokens[i - 1].end, tok.start);
    const isCommandArg = spec.commandArgs.indexOf(argIndex) !== -1;
    if (isCommandArg && tok.kind === 'word') {
      // Kapcsos zárójel nélküli parancs-argumentum (#1 #GAG {x}, #LINE ignore #SHOW {..}):
      // az utasítás hátralévő része egy beágyazott utasítás.
      return out + gap + formatInstruction(core.substring(tok.start), indent);
    }
    if (tok.kind === 'block') {
      out += ' ' + (isCommandArg ? formatBlock(tok.content as string, indent) : tok.text);
    } else {
      out += gap + tok.text;
    }
  }
  return out;
}

// Van-e az utasításnak önálló {argumentum} blokkja (nem a szóhoz tapadó @fn{..}/${..} hivatkozás)?
function hasArgumentBlock(instruction: string): boolean {
  const tokens = tokenize(instruction.trim());
  if (tokens === null) return instruction.indexOf('{') !== -1;
  for (const tok of tokens) {
    if (tok.kind === 'block') return true;
  }
  return false;
}

// Parancsblokk formázása. indent = annak a sornak a szintje, ahol a nyitó kapcsos zárójel áll.
function formatBlock(content: string, indent: number): string {
  const parts = splitTopLevel(content, ';');
  while (parts.length > 0 && parts[parts.length - 1].trim() === '') {
    parts.pop();   // a záró pontosvessző utáni üres darab nem parancs
  }
  if (parts.length === 0) return '{' + content.trim() + '}';
  if (parts.length === 1 && !hasArgumentBlock(parts[0])) {
    // Egyetlen parancs, amelynek nincs kapcsos argumentuma (a @fn{..} / ${..}
    // hivatkozás a szó része, nem argumentum): egy sorban marad.
    return '{' + formatInstruction(parts[0], indent) + '}';
  }
  const innerIndent = "  ".repeat(indent + 1);
  let lines = "{\n";
  for (const part of parts) {
    lines += innerIndent + formatInstruction(part, indent + 1);
    if (parts.length > 1) { lines += ";"; }
    lines += "\n";
  }
  lines += "  ".repeat(indent) + "}";
  return lines;
}

// Egy felső szintű szakasz (sor vagy ;-vel elválasztott parancs) formázása,
// a körülötte lévő whitespace megtartásával.
function formatTopSegment(segment: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(segment);
  if (!m) return segment;
  const lead = m[1], core = m[2], trail = m[3];
  if (core === '') return segment;
  return lead + formatInstruction(core, 0) + trail;
}

export function formatTinCode(input: string): string {
  const crlf = input.indexOf('\r\n') !== -1;
  const src = input.replace(/\r\n/g, '\n');
  let output = "";
  let depth = 0;
  let segmentStart = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '{') {
      depth++;
    } else if (c === '}') {
      if (depth > 0) depth--;
    } else if (depth === 0 && (c === '\n' || c === ';')) {
      output += formatTopSegment(src.substring(segmentStart, i)) + c;
      segmentStart = i + 1;
    }
  }
  output += formatTopSegment(src.substring(segmentStart));
  return crlf ? output.replace(/\n/g, '\r\n') : output;
}

/* --- VS Code extension kód --- */

export function activate(context: vscode.ExtensionContext) {
  // Dokumentumformázó provider regisztrálása .tin fájlokhoz
  const provider: vscode.DocumentFormattingEditProvider = {
    provideDocumentFormattingEdits(document: vscode.TextDocument): vscode.TextEdit[] {
      const fullRange = new vscode.Range(
        document.positionAt(0),
        document.positionAt(document.getText().length)
      );
      const formatted = formatTinCode(document.getText());
      return [vscode.TextEdit.replace(fullRange, formatted)];
    }
  };

  const disposableProvider = vscode.languages.registerDocumentFormattingEditProvider(
    { scheme: 'file', language: 'tin' },
    provider
  );
  context.subscriptions.push(disposableProvider);

  // Parancs regisztrálása, mely a beépített formázó parancsot hívja meg (ezt a keybinding aktiválja)
  const command = vscode.commands.registerCommand('extension.formatTin', () => {
    if (vscode.window.activeTextEditor) {
      vscode.commands.executeCommand('editor.action.formatDocument');
    }
  });
  context.subscriptions.push(command);
}

export function deactivate() { }
