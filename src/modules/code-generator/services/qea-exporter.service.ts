import { Injectable } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { QeaWriter } from './qea/qea-writer';

/** Genera repositorios SQLite aislados; no ejecuta ni requiere herramientas CASE (XMI 2.1). */
@Injectable()
export class QeaExporterService {
  private readonly engine = initSqlJs();

  /** Crea una copia de EABase, aplica documentos autorizados y verifica su integridad. */
  async export(name: string, documents: string[]): Promise<Buffer> {
    const [SQL, template] = await Promise.all([
      this.engine, readFile(join(__dirname, '../templates/qea/eabase.qea')),
    ]);
    const db = new SQL.Database(template);
    try {
      db.run('BEGIN');
      const writer = new QeaWriter(db);
      writer.setRootName(name);
      for (const [index, document] of documents.entries()) {
        try { writer.append(document); }
        catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown export error';
          throw new Error(`QEA document ${index + 1}/${documents.length}: ${message}`, { cause: error });
        }
      }
      db.run('COMMIT');
      if (db.exec('PRAGMA integrity_check')[0]?.values[0]?.[0] !== 'ok') throw new Error('Invalid QEA database');
      return Buffer.from(db.export());
    } finally { db.close(); }
  }
}
