// A formázó tesztjei. Futtatás (node vagy Electron-as-node):
//   node test/formatter.test.js                      -> egységtesztek
//   node test/formatter.test.js --files a.tin b.tin  -> fájlok: veszteségmentesség + idempotencia
//   node test/formatter.test.js --files a.tin --out DIR  -> a formázott eredményt DIR alá is kiírja
//   node test/formatter.test.js --impl PATH          -> másik (pl. régi) extension.js tesztelése
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

// A 'vscode' modul csak a VS Code-on belül létezik: a tiszta formázó függvényekhez nem kell.
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return {};
  return origLoad.apply(this, arguments);
};

const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i !== -1 && i + 1 < args.length ? args[i + 1] : null;
}
const implPath = argValue('--impl') || path.join(__dirname, '..', 'out', 'extension.js');
const { formatTinCode } = require(path.resolve(implPath));

// Veszteségmentesség: whitespace-en és pontosvesszőn kívül (és kis/nagybetűtől eltekintve)
// a formázó semmit nem adhat hozzá és nem vehet el.
function skeleton(s) {
  return s.replace(/[\s;]/g, '').toLowerCase();
}

let failures = 0;
function check(name, cond, detail) {
  if (cond) {
    console.log('  PASS ' + name);
  } else {
    failures++;
    console.log('  FAIL ' + name + (detail ? '\n       ' + String(detail).replace(/\n/g, '\n       ') : ''));
  }
}

function unitTests() {
  console.log('Egysegtesztek (' + implPath + ')');
  const cases = [
    {
      name: '#FOREACH lista egysoros marad, nem kap zaro pontosvesszot',
      input: '#ALIAS {x} {\n  #FOREACH {langkard;jegtor;kokalapacs} {fegyvernev} {add $fegyvernev 1};\n}\n',
      expect: (out) => out === '#ALIAS {x} {\n  #FOREACH {langkard;jegtor;kokalapacs} {fegyvernev} {add $fegyvernev 1}\n}\n'
    },
    {
      name: '#FOREACH lista egysorosbol (nyers alias) is egysoros marad',
      input: '#ALIAS {megfogva_local} {#FOREACH {langkard;jegtor} {fegyvernev} {#IF {@contains{$fegyvernev;%0}} {add $fegyvernev 1}}}\n',
      expect: (out) => out.indexOf('#FOREACH {langkard;jegtor} {fegyvernev} {') !== -1 && out.indexOf('jegtor;\n') === -1
    },
    {
      name: '#REPLACE zaro szokoze megmarad',
      input: '#ACTION {Az Ido Kereke nem tudott hatni %1} {\n  #REPLACE {temp} {_az } {};\n  #REPLACE {temp} {_a } {};\n}\n',
      expect: (out) => out.indexOf('{_az } {}') !== -1 && out.indexOf('{_a } {}') !== -1
    },
    {
      name: '#NOP szovegeben levo #ACTION nem indit formazast, a ket sor erintetlen',
      input: '#NOP { - tintinben soronkent CSAK EGY #ACTION fut, ezert ahol a global mar     }\n#NOP {   figyel ugyanarra a sorra, ott a magus-logika a global altal hivott    }\n',
      expect: (out, input) => out === input
    },
    {
      name: '#NOP kommentben a #wait nem lesz nagybetus',
      input: '#NOP {magus_eves: a zmud #10 {p;#wait 5000;nyammog}, a vegen lefut %2};\n#nop sima komment #send-del\n',
      expect: (out) => out.indexOf('#wait 5000') !== -1 && out.indexOf('#NOP sima komment #send-del') !== -1
    },
    {
      name: 'tobb parancsos blokk tordelve, pontosvesszovel (eddigi stilus)',
      input: '#ALIAS {felkeles} {\n  #IF {"$v" == "tkaloz"} {ts;t1 barlang;t2 pihen};\n}\n',
      expect: (out) => out === '#ALIAS {felkeles} {\n  #IF {"$v" == "tkaloz"} {\n    ts;\n    t1 barlang;\n    t2 pihen;\n  }\n}\n'
    },
    {
      name: 'egy parancsos, beagyazott zarojeles blokk tobbsoros (eddigi stilus)',
      input: '#ALIAS {bs} {#IF {"$v" != "tfoldrenges"} {beallit szemuveg}}\n',
      expect: (out) => out === '#ALIAS {bs} {\n  #IF {"$v" != "tfoldrenges"} {beallit szemuveg}\n}\n'
    },
    {
      name: 'egy parancsos level-blokk egysoros, trimmelve',
      input: '#ALIAS {hh} {  ev return find_player("%1")->query_history()  }\n',
      expect: (out) => out === '#ALIAS {hh} {ev return find_player("%1")->query_history()}\n'
    },
    {
      name: 'ismeretlen alias blokk-argumentuma szo szerint marad',
      input: '#ALIAS {x} {\n  magus_eves 10 {o;ki;ha;#2 ny;#2 e;ton};\n}\n',
      expect: (out) => out === '#ALIAS {x} {\n  magus_eves 10 {o;ki;ha;#2 ny;#2 e;ton}\n}\n'
    },
    {
      name: '#SHOWME szovege pontosvesszovel szo szerint marad',
      input: '#ALIAS {x} {\n  #SHOWME {a; b; c};\n  ki;\n}\n',
      expect: (out) => out.indexOf('#SHOWME {a; b; c};') !== -1
    },
    {
      name: '#ACTION mintaja pontosvesszovel szo szerint marad',
      input: '#ACTION {^%1 mondja: a;b$} {\n  ki;\n  be;\n}\n',
      expect: (out) => out.indexOf('#ACTION {^%1 mondja: a;b$} {') !== -1
    },
    {
      name: '#1 #GAG es #LINE ignore #SHOW (zarojel nelkuli parancs-argumentum)',
      input: '#ALIAS {x} {\n  #1 #GAG {LT:};\n  #LINE ignore #SHOW {<acf>DEBUG: %0};\n  #0 debug fogja: $fegyver;\n}\n',
      expect: (out) => out.indexOf('  #1 #GAG {LT:};\n  #LINE ignore #SHOW {<acf>DEBUG: %0};\n  #0 debug fogja: $fegyver;\n') !== -1
    },
    {
      name: '#LINE LOG argumentumai adatok',
      input: '#ALIAS {debug} {#LINE LOG {C:/x/y.log} {DEBUG: %0}}\n',
      expect: (out) => out === '#ALIAS {debug} {\n  #LINE LOG {C:/x/y.log} {DEBUG: %0}\n}\n'
    },
    {
      name: '#gts es #0 {..} blokkja parancsblokk',
      input: '#EVENT {SESSION DISCONNECTED} {\n  #gts {#DELAY {$reconnect_delay} {connect_mud}};\n  #0 {debug x; debug y};\n}\n',
      expect: (out) => out.indexOf('  #gts {\n    #DELAY {$reconnect_delay} {connect_mud}\n  };\n') !== -1 && out.indexOf('  #0 {\n    debug x;\n    debug y;\n  };\n') !== -1
    },
    {
      name: 'kisbetus ismert parancs nagybetus lesz, #gts marad',
      input: '#var name {Gandalf}\n#action {You are hungry} {eat bread}\n#gts {ki}\n',
      expect: (out) => out === '#VAR name {Gandalf}\n#ACTION {You are hungry} {eat bread}\n#gts {ki}\n'
    },
    {
      name: '#IF harmadik (else) blokkja is parancsblokk',
      input: '#IF {$szint < 35} {feny} {varazsszem;ki}\n',
      expect: (out) => out === '#IF {$szint < 35} {feny} {\n  varazsszem;\n  ki;\n}\n'
    },
    {
      name: '#DELAY nevvel es idovel: csak a kozepso blokk parancs',
      input: '#ALIAS {x} {\n  #DELAY keep_alive {ka; infosav} {60};\n}\n',
      expect: (out) => out === '#ALIAS {x} {\n  #DELAY keep_alive {\n    ka;\n    infosav;\n  } {60}\n}\n'
    },
    {
      name: 'ures parancs (;;) a blokk kozepen megmarad',
      input: '#ALIAS {x} {a;;b}\n',
      expect: (out) => out === '#ALIAS {x} {\n  a;\n  ;\n  b;\n}\n'
    },
    {
      name: '@word{{%0};1} es ${%1} valtozo-hivatkozas erintetlen',
      input: '#ALIAS {add} {\n  #IF {@isnumber{@word{{%0};1}}} {#MATH {%1} {${%1} + %2}};\n}\n',
      expect: (out) => out === '#ALIAS {add} {\n  #IF {@isnumber{@word{{%0};1}}} {\n    #MATH {%1} {${%1} + %2}\n  }\n}\n'
    },
    {
      name: '#LIST create tobbsoros adatblokkja szo szerint marad',
      input: '#LIST {sajat_karakterek} {create} {\n  hogi;vad;baiyla;\n  thaythek;orgul\n}\n',
      expect: (out, input) => out === input
    },
    {
      name: 'CRLF sorvegek megmaradnak',
      input: '#ALIAS {x} {a;b}\r\n#VAR y 1\r\n',
      expect: (out) => out === '#ALIAS {x} {\r\n  a;\r\n  b;\r\n}\r\n#VAR y 1\r\n'
    },
    {
      name: 'hibas (nyitva maradt) zarojel: semmi nem veszik el',
      input: '#ALIAS {x} {a;b\n#VAR y 1\n',
      expect: (out, input) => skeleton(out) === skeleton(input)
    },
    {
      name: 'ASCII-art szokozei megmaradnak (debug   ("-._   ("-._)',
      input: '#ALIAS {next} {\n  debug   ("-._   ("-._   ("-._;\n  debug    )   )   )   );\n}\n',
      expect: (out, input) => out === input
    }
  ];
  for (const c of cases) {
    let out;
    try {
      out = formatTinCode(c.input);
    } catch (e) {
      check(c.name, false, 'kivetel: ' + e.message);
      continue;
    }
    const ok = c.expect(out, c.input);
    check(c.name, ok, ok ? '' : 'kimenet:\n' + out);
    check(c.name + ' [veszteseg-mentes]', skeleton(out) === skeleton(c.input));
    check(c.name + ' [idempotens]', formatTinCode(out) === out);
  }
}

function fileTests(files, outDir) {
  console.log('Fajltesztek (' + implPath + ')');
  for (const f of files) {
    const input = fs.readFileSync(f, 'utf8');
    let out;
    try {
      out = formatTinCode(input);
    } catch (e) {
      check(path.basename(f) + ': kivetel', false, e.message);
      continue;
    }
    const lossless = skeleton(out) === skeleton(input);
    const idem = formatTinCode(out) === out;
    const braceIn = (input.match(/[{}]/g) || []).length;
    const braceOut = (out.match(/[{}]/g) || []).length;
    const changedLines = countChangedLines(input, out);
    check(path.basename(f) + ': veszteseg-mentes', lossless, lossless ? '' : firstSkeletonDiff(input, out));
    check(path.basename(f) + ': idempotens', idem);
    check(path.basename(f) + ': zarojelszam azonos (' + braceIn + ')', braceIn === braceOut);
    console.log('       valtozott sorok (eredeti -> formazott): ' + changedLines);
    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, path.basename(f)), out);
    }
  }
}

function countChangedLines(a, b) {
  const la = a.split(/\r?\n/), lb = b.split(/\r?\n/);
  // egyszeru becsles: a ket sorhalmaz szimmetrikus kulonbsege
  const setA = new Map();
  for (const l of la) setA.set(l, (setA.get(l) || 0) + 1);
  let diff = 0;
  for (const l of lb) {
    const n = setA.get(l) || 0;
    if (n > 0) setA.set(l, n - 1); else diff++;
  }
  return diff;
}

function firstSkeletonDiff(a, b) {
  const sa = skeleton(a), sb = skeleton(b);
  let i = 0;
  while (i < sa.length && i < sb.length && sa[i] === sb[i]) i++;
  return 'elso elteres a(z) ' + i + '. jelnel:\n eredeti:  ...' + sa.substr(Math.max(0, i - 40), 100) + '\n formazott: ...' + sb.substr(Math.max(0, i - 40), 100);
}

const filesIdx = args.indexOf('--files');
if (filesIdx === -1) {
  unitTests();
} else {
  const files = [];
  for (let i = filesIdx + 1; i < args.length && args[i].indexOf('--') !== 0; i++) files.push(args[i]);
  fileTests(files, argValue('--out'));
}
console.log(failures === 0 ? 'MINDEN TESZT SIKERES' : (failures + ' TESZT HIBAS'));
process.exit(failures === 0 ? 0 : 1);
