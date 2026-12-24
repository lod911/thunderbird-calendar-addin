/** Kleine Syntax-Hervorhebung: zerlegt Code in gefärbte Stücke. Bewusst grob, dafür winzig. */

export type TokenKind = 'comment' | 'string' | 'keyword' | 'number' | 'name' | 'plain'

export interface Token {
  kind: TokenKind
  text: string
}

/** Auf hellem Grund gut lesbar; überstehen auch umgefärbte Darstellungen */
export const TOKEN_COLORS: Record<Exclude<TokenKind, 'plain'>, string> = {
  comment: '#57606a',
  string: '#0a3069',
  keyword: '#cf222e',
  number: '#0550ae',
  name: '#8250df',
}

interface Language {
  name: string
  /** Regeln in der Reihenfolge ihres Vorrangs */
  rules: [TokenKind, RegExp][]
}

const words = (list: string, flags = '') =>
  new RegExp(`\\b(?:${list.split(' ').join('|')})\\b`, flags)

const C_COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/
const HASH_COMMENT = /#[^\n]*/
const STRING = /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/
const NUMBER = /\b(?:0x[\da-f_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)\b/i
const CALL = /\b[A-Za-z_$][\w$]*(?=\s*\()/

const JS_WORDS =
  'abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let namespace new null of private protected public readonly return satisfies set static super switch this throw true try type typeof undefined unknown var void while with yield'

const LANGUAGES: Record<string, Language> = {
  text: { name: 'Nur Text', rules: [] },
  js: {
    name: 'JavaScript / TypeScript',
    rules: [
      ['comment', C_COMMENT],
      ['string', /`(?:\\.|[^`\\])*`?|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/],
      ['keyword', words(JS_WORDS)],
      ['number', NUMBER],
      ['name', CALL],
    ],
  },
  json: {
    name: 'JSON',
    rules: [
      ['name', /"(?:\\.|[^"\\\n])*"(?=\s*:)/],
      ['string', /"(?:\\.|[^"\\\n])*"?/],
      ['keyword', words('true false null')],
      ['number', /-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/i],
    ],
  },
  html: {
    name: 'HTML / XML',
    rules: [
      ['comment', /<!--[\s\S]*?(?:-->|$)/],
      ['keyword', /<\/?[\w:-]+|\/?>/],
      ['string', /"[^"]*"|'[^']*'/],
      ['name', /\b[\w:-]+(?==)/],
    ],
  },
  css: {
    name: 'CSS',
    rules: [
      ['comment', /\/\*[\s\S]*?(?:\*\/|$)/],
      ['string', STRING],
      ['keyword', /@[\w-]+|!important/],
      ['name', /[\w-]+(?=\s*:[^{}]*[;}\n])/],
      ['number', /#[\da-f]{3,8}\b|-?\b\d+(?:\.\d+)?(?:px|em|rem|%|pt|vh|vw|s|ms|deg)?/i],
    ],
  },
  python: {
    name: 'Python',
    rules: [
      ['comment', HASH_COMMENT],
      [
        'string',
        /"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/,
      ],
      [
        'keyword',
        words(
          'and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield',
        ),
      ],
      ['number', NUMBER],
      ['name', CALL],
    ],
  },
  bash: {
    name: 'Bash / Shell',
    rules: [
      ['comment', /(?<![\w$])#[^\n]*/],
      ['string', STRING],
      ['name', /\$\{?[\w@#?*]+\}?/],
      [
        'keyword',
        words(
          'if then else elif fi for while until do done case esac function in return exit export local sudo cd echo',
        ),
      ],
      ['number', /\b\d+\b/],
    ],
  },
  powershell: {
    name: 'PowerShell',
    rules: [
      ['comment', /<#[\s\S]*?(?:#>|$)|#[^\n]*/],
      ['string', /"(?:`.|[^"`])*"?|'[^']*'?/],
      ['name', /\$[\w:]+/],
      [
        'keyword',
        words(
          'begin break catch class continue data do dynamicparam else elseif end exit filter finally for foreach from function if in param process return switch throw trap try until while',
          'i',
        ),
      ],
      ['name', /\b[A-Za-z]+-[A-Za-z]+\b/],
      ['number', NUMBER],
    ],
  },
  sql: {
    name: 'SQL',
    rules: [
      ['comment', /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/],
      ['string', /'(?:''|[^'])*'?/],
      [
        'keyword',
        words(
          'add all alter and as asc begin between by case commit create cross database default delete desc distinct drop else end exec exists from full group having in index inner insert into is join key left like limit not null offset on or order outer primary procedure references right rollback select set table then top truncate union unique update values view when where with',
          'i',
        ),
      ],
      ['number', NUMBER],
      ['name', CALL],
    ],
  },
  csharp: {
    name: 'C# / Java / C++',
    rules: [
      ['comment', C_COMMENT],
      ['string', /[$@]*"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])'/],
      [
        'keyword',
        words(
          'abstract async await base bool boolean break byte case catch char class const continue decimal default delete do double else enum event explicit extends extern false final finally float for foreach get goto if implements import in include init int interface internal is lock long namespace new null object operator out override package params private protected public readonly record ref return sealed set short sizeof static string struct super switch this throw throws true try typeof uint ulong unsafe ushort using var virtual void volatile where while yield',
        ),
      ],
      ['number', NUMBER],
      ['name', CALL],
    ],
  },
  yaml: {
    name: 'YAML / INI',
    rules: [
      ['comment', /(?<!\S)[#;][^\n]*/],
      ['string', STRING],
      ['keyword', /^\s*\[[^\]\n]*\]/m],
      ['name', /[\w.-]+(?=\s*[:=](?:\s|$|[^/]))/],
      ['number', /\b\d+(?:\.\d+)?\b/],
      ['keyword', words('true false null yes no on off')],
    ],
  },
}

export const CODE_LANGUAGES: readonly { id: string; name: string }[] = Object.entries(
  LANGUAGES,
).map(([id, { name }]) => ({ id, name }))

export function tokenize(code: string, language: string): Token[] {
  const rules = LANGUAGES[language]?.rules ?? []
  if (rules.length === 0) return code ? [{ kind: 'plain', text: code }] : []
  const tokens: Token[] = []
  const push = (kind: TokenKind, text: string) => {
    const last = tokens.at(-1)
    if (last?.kind === kind) last.text += text
    else if (text) tokens.push({ kind, text })
  }
  // Ein gemeinsamer Ausdruck: An jeder Stelle gewinnt die erste passende Regel
  const flags = new Set(rules.flatMap(([, rule]) => [...rule.flags]))
  const sticky = rules.map(([kind, rule]) => ({
    kind,
    rule: new RegExp(rule.source, [...new Set([...rule.flags, 'y'])].join('')),
  }))
  const search = new RegExp(
    rules.map(([, rule]) => `(?:${rule.source})`).join('|'),
    [...new Set([...flags, 'g'])].join(''),
  )
  let position = 0
  while (position < code.length) {
    search.lastIndex = position
    const next = search.exec(code)
    if (!next) break
    push('plain', code.slice(position, next.index))
    let matched = false
    for (const { kind, rule } of sticky) {
      rule.lastIndex = next.index
      const text = rule.exec(code)?.[0]
      if (!text) continue
      push(kind, text)
      position = next.index + text.length
      matched = true
      break
    }
    if (!matched) {
      push('plain', code[next.index] ?? '')
      position = next.index + 1
    }
  }
  push('plain', code.slice(position))
  return tokens
}
