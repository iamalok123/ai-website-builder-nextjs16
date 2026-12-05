function buildDatabaseSyncClassBody(): string {
    return `
class DatabaseSync {
  constructor(filename = './database.sqlite') {
    this.jsonFile = filename.endsWith('.json') ? filename : filename.replace(/\\.[^.]+$/, '') + '.json';
    this.store = {};
    try {
      if (fs.existsSync(this.jsonFile)) {
        this.store = JSON.parse(fs.readFileSync(this.jsonFile, 'utf-8'));
      }
    } catch {
      this.store = {};
    }
  }

  _persist() {
    try {
      fs.writeFileSync(this.jsonFile, JSON.stringify(this.store, null, 2), 'utf-8');
    } catch (e) {
      console.error('[DatabaseSync Shim] Persist error:', e);
    }
  }

  pragma() {}
  close() {}

  _coerceLiteral(raw) {
    const t = raw.trim();
    if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
      return t.slice(1, -1);
    }
    if (/^null$/i.test(t)) return null;
    if (/^true$/i.test(t)) return true;
    if (/^false$/i.test(t)) return false;
    if (/^-?\\d+(?:\\.\\d+)?$/.test(t)) return Number(t);
    return t;
  }

  _valuesEqual(rowVal, targetVal) {
    if (rowVal === undefined || rowVal === null) {
      return targetVal === undefined || targetVal === null;
    }
    if (targetVal === undefined || targetVal === null) return false;
    if (typeof rowVal === 'boolean') {
      if (typeof targetVal === 'boolean') return rowVal === targetVal;
      if (targetVal === 1 || targetVal === '1' || targetVal === 'true') return rowVal === true;
      if (targetVal === 0 || targetVal === '0' || targetVal === 'false') return rowVal === false;
    }
    if (typeof targetVal === 'boolean') {
      if (rowVal === 1 || rowVal === '1') return targetVal === true;
      if (rowVal === 0 || rowVal === '0') return targetVal === false;
    }
    if (
      (typeof rowVal === 'number' || (typeof rowVal === 'string' && /^-?\\d+(?:\\.\\d+)?$/.test(rowVal.trim()))) &&
      (typeof targetVal === 'number' || (typeof targetVal === 'string' && /^-?\\d+(?:\\.\\d+)?$/.test(targetVal.trim())))
    ) {
      return Number(rowVal) === Number(targetVal);
    }
    return String(rowVal) === String(targetVal);
  }

  _filterRows(rows, sql, args, initialArgOffset = 0) {
    const whereMatch = sql.match(/\\bWHERE\\b\\s+([\\s\\S]+?)(?:\\bORDER\\s+BY\\b|\\bGROUP\\s+BY\\b|\\bLIMIT\\b|\\bOFFSET\\b|;|$)/i);
    if (!whereMatch) {
      return { filtered: [...rows], nextArgIndex: initialArgOffset };
    }
    let argIdx = initialArgOffset;
    const clauses = whereMatch[1].trim().split(/\\s+AND\\s+/i);
    const predicates = clauses.map((clause) => {
      const likeParam = clause.match(/^(?:[a-zA-Z0-9_]+\\.)?([a-zA-Z0-9_]+)\\s+LIKE\\s+\\?$/i);
      if (likeParam) {
        const col = likeParam[1];
        const pattern = String(args[argIdx++] ?? '').replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\\\$&').replace(/%/g, '.*').replace(/_/g, '.');
        const re = new RegExp('^' + pattern + '$', 'i');
        return (r) => re.test(String(r[col] ?? ''));
      }
      const eqParam = clause.match(/^(?:[a-zA-Z0-9_]+\\.)?([a-zA-Z0-9_]+)\\s*=\\s*\\?$/i);
      if (eqParam) {
        const col = eqParam[1];
        const expected = args[argIdx++];
        return (r) => this._valuesEqual(r[col], expected);
      }
      const eqLiteral = clause.match(/^(?:[a-zA-Z0-9_]+\\.)?([a-zA-Z0-9_]+)\\s*=\\s*(.+)$/i);
      if (eqLiteral) {
        const col = eqLiteral[1];
        const expected = this._coerceLiteral(eqLiteral[2]);
        return (r) => this._valuesEqual(r[col], expected);
      }
      return () => true;
    });
    const filtered = rows.filter((row) => predicates.every((fn) => fn(row)));
    return { filtered, nextArgIndex: argIdx };
  }

  _applyOrderAndLimit(rows, sql, args, argOffset) {
    let result = [...rows];
    let idx = argOffset;
    const orderMatch = sql.match(/\\bORDER\\s+BY\\s+(?:[a-zA-Z0-9_]+\\.)?([a-zA-Z0-9_]+)(?:\\s+(ASC|DESC))?/i);
    if (orderMatch) {
      const col = orderMatch[1];
      const desc = (orderMatch[2] || 'ASC').toUpperCase() === 'DESC';
      result.sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (av == null && bv == null) return 0;
        if (av == null) return desc ? 1 : -1;
        if (bv == null) return desc ? -1 : 1;
        if (typeof av === 'number' && typeof bv === 'number') {
          return desc ? bv - av : av - bv;
        }
        const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
        return desc ? -cmp : cmp;
      });
    }
    const limitMatch = sql.match(/\\bLIMIT\\s+(\\?|\\d+)(?:\\s+OFFSET\\s+(\\?|\\d+))?/i);
    if (limitMatch) {
      const rawLimit = limitMatch[1] === '?' ? Number(args[idx++]) : Number(limitMatch[1]);
      const rawOffset = limitMatch[2] ? (limitMatch[2] === '?' ? Number(args[idx++]) : Number(limitMatch[2])) : 0;
      const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
      const limit = Number.isFinite(rawLimit) && rawLimit >= 0 ? rawLimit : result.length;
      result = result.slice(offset, offset + limit);
    }
    return result;
  }

  exec(sql) {
    const matches = [...sql.matchAll(/CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?([a-zA-Z0-9_]+)/gi)];
    let changed = false;
    for (const match of matches) {
      if (match[1]) {
        const table = match[1].toLowerCase();
        if (!this.store[table]) {
          this.store[table] = [];
          changed = true;
        }
      }
    }
    if (changed) this._persist();
  }

  prepare(sql) {
    const trimmed = sql.trim();
    const self = this;

    if (/^SELECT/i.test(trimmed)) {
      const match = trimmed.match(/FROM\\s+([a-zA-Z0-9_]+)/i);
      const table = match ? match[1].toLowerCase() : 'items';
      const countMatch = trimmed.match(/^SELECT\\s+COUNT\\s*\\([^)]*\\)(?:\\s+AS\\s+([a-zA-Z0-9_]+))?/i);
      return {
        all(...args) {
          const rows = self.store[table] || [];
          const { filtered, nextArgIndex } = self._filterRows(rows, trimmed, args, 0);
          if (countMatch) {
            const alias = countMatch[1] || 'count';
            return [{ [alias]: filtered.length }];
          }
          return self._applyOrderAndLimit(filtered, trimmed, args, nextArgIndex);
        },
        get(...args) {
          const rows = self.store[table] || [];
          const { filtered, nextArgIndex } = self._filterRows(rows, trimmed, args, 0);
          if (countMatch) {
            const alias = countMatch[1] || 'count';
            return { [alias]: filtered.length };
          }
          const ordered = self._applyOrderAndLimit(filtered, trimmed, args, nextArgIndex);
          return ordered[0] || null;
        },
        run() { return { changes: 0 }; }
      };
    }

    if (/^INSERT/i.test(trimmed)) {
      const match = trimmed.match(/INTO\\s+([a-zA-Z0-9_]+)\\s*\\(([^)]+)\\)/i);
      const table = match ? match[1].toLowerCase() : 'items';
      const cols = match ? match[2].split(',').map(c => c.trim()) : [];
      const valuesMatch = trimmed.match(/VALUES\\s*\\(([^)]+)\\)/i);
      const valueExprs = valuesMatch ? valuesMatch[1].split(',').map(v => v.trim()) : [];
      return {
        run(...args) {
          if (!self.store[table]) self.store[table] = [];
          const rows = self.store[table];
          const nextId = rows.length > 0 ? Math.max(...rows.map(r => Number(r.id) || 0)) + 1 : 1;
          const newRow = { id: nextId };
          let argIdx = 0;
          cols.forEach((col, idx) => {
            const expr = valueExprs[idx];
            if (!expr || expr === '?') {
              newRow[col] = args[argIdx] !== undefined ? args[argIdx] : null;
              argIdx++;
            } else {
              newRow[col] = self._coerceLiteral(expr);
            }
          });
          newRow.created_at = newRow.created_at || new Date().toISOString();
          rows.push(newRow);
          self._persist();
          return { lastInsertRowid: nextId, changes: 1 };
        },
        all() { return []; },
        get() { return null; }
      };
    }

    if (/^UPDATE/i.test(trimmed)) {
      const match = trimmed.match(/UPDATE\\s+([a-zA-Z0-9_]+)/i);
      const table = match ? match[1].toLowerCase() : 'items';
      const setMatch = trimmed.match(/\\bSET\\s+([\\s\\S]+?)(?:\\s+\\bWHERE\\b|$)/i);
      const assignments = setMatch ? setMatch[1].split(',').map(s => s.trim()) : [];
      return {
        run(...args) {
          const rows = self.store[table] || [];
          let argIdx = 0;
          const updates = [];
          for (const part of assignments) {
            const m = part.match(/^([a-zA-Z0-9_]+)\\s*=\\s*(.+)$/);
            if (!m) continue;
            const col = m[1];
            const rhs = m[2].trim();
            if (rhs === '?') {
              const val = args[argIdx++];
              updates.push((row) => { row[col] = val; });
            } else if (/^NOT\\s+/i.test(rhs)) {
              updates.push((row) => { row[col] = row[col] ? 0 : 1; });
            } else {
              const literalVal = self._coerceLiteral(rhs);
              updates.push((row) => { row[col] = literalVal; });
            }
          }
          const { filtered } = self._filterRows(rows, trimmed, args, argIdx);
          if (filtered.length > 0) {
            for (const row of filtered) {
              for (const applyFn of updates) applyFn(row);
            }
            self._persist();
          }
          return { changes: filtered.length };
        },
        all() { return []; },
        get() { return null; }
      };
    }

    if (/^DELETE/i.test(trimmed)) {
      const match = trimmed.match(/FROM\\s+([a-zA-Z0-9_]+)/i);
      const table = match ? match[1].toLowerCase() : 'items';
      return {
        run(...args) {
          if (!self.store[table]) return { changes: 0 };
          const rows = self.store[table];
          if (!/\\bWHERE\\b/i.test(trimmed)) {
            const count = rows.length;
            self.store[table] = [];
            if (count > 0) self._persist();
            return { changes: count };
          }
          const { filtered } = self._filterRows(rows, trimmed, args, 0);
          if (filtered.length === 0) return { changes: 0 };
          const toDelete = new Set(filtered);
          self.store[table] = rows.filter((r) => !toDelete.has(r));
          self._persist();
          return { changes: toDelete.size };
        },
        all() { return []; },
        get() { return null; }
      };
    }

    return {
      run() { return { changes: 0 }; },
      all() { return []; },
      get() { return null; }
    };
  }
}`.trim();
}

export const SQLITE_SHIM_CODE = `
import fs from 'node:fs';

export ${buildDatabaseSyncClassBody()}
`.trim();

export const SQLITE_SHIM_CJS_CODE = `
const fs = require('node:fs');

${buildDatabaseSyncClassBody()}

module.exports = { DatabaseSync };
`.trim();
