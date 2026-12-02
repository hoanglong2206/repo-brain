import { describe, expect, it } from 'vitest';
import { DbSchemaExtractor } from '../db-schema-extractor.js';

describe('DbSchemaExtractor', () => {
  const extractor = new DbSchemaExtractor();

  it('extracts Drizzle SQLite/PG tables, primary keys, nullability, and references', async () => {
    const code = `
      import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

      export const users = sqliteTable('users', {
        id: text('id').primaryKey(),
        email: text('email').notNull(),
      });

      export const orders = sqliteTable('orders', {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull().references(() => users.id),
        totalCents: integer('total_cents'),
      });
    `;

    const entities = await extractor.extract('src/db/schema.ts', code);
    expect(entities).toHaveLength(2);
    expect(entities[0]).toMatchObject({
      tableName: 'users',
      schemaName: 'sqlite',
      columns: [
        { name: 'id', type: 'text', isPrimaryKey: true, nullable: false },
        { name: 'email', type: 'text', isPrimaryKey: false, nullable: false },
      ],
    });
    expect(entities[1]).toMatchObject({
      tableName: 'orders',
      relations: [{ field: 'userId', targetTable: 'users', kind: 'many-to-one' }],
    });
  });

  it('extracts Java JPA @Entity/@Table columns and relationships', async () => {
    const javaCode = `
      @Entity
      @Table(name = "purchase_orders", schema = "billing")
      public class PurchaseOrder {
        @Id
        private Long id;

        @Column(name = "order_code", nullable = false)
        private String orderCode;

        @ManyToOne
        private Customer customer;
      }
    `;

    const entities = await extractor.extract('src/main/java/com/acme/PurchaseOrder.java', javaCode);
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      tableName: 'purchase_orders',
      schemaName: 'billing',
      columns: [
        { name: 'id', type: 'Long', isPrimaryKey: true, nullable: false },
        { name: 'order_code', type: 'String', isPrimaryKey: false, nullable: false },
      ],
      relations: [{ field: 'customer', targetTable: 'Customer', kind: 'many-to-one' }],
    });
  });

  it('extracts Oracle/Postgres SQL CONSTRAINT PRIMARY KEY, ALTER TABLE FOREIGN KEY, comments, and compound types', async () => {
    const oracleDdl = `
      -- Batch header table
      CREATE TABLE CM_MIG_BATCH (
        BATCH_ID VARCHAR2(50) NOT NULL,
        TOTAL_AMOUNT NUMBER(19, 2),
        CONTRACT_ID VARCHAR2(50) NOT NULL,
        CONSTRAINT PK_CM_MIG_BATCH PRIMARY KEY (BATCH_ID)
      ) TABLESPACE USERS;

      /* Foreign key applied separately via ALTER TABLE */
      ALTER TABLE CM_MIG_BATCH
        ADD CONSTRAINT FK_BATCH_CONTRACT FOREIGN KEY (CONTRACT_ID) REFERENCES CM_CONTRACT(CONTRACT_ID);
    `;

    const entities = await extractor.extract(
      'src/main/resources/db.migration/02.ddl_cm_mig_batch.sql',
      oracleDdl,
    );
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      tableName: 'CM_MIG_BATCH',
      columns: [
        { name: 'BATCH_ID', type: 'VARCHAR2(50)', isPrimaryKey: true, nullable: false },
        { name: 'TOTAL_AMOUNT', type: 'NUMBER(19, 2)', isPrimaryKey: false, nullable: true },
        { name: 'CONTRACT_ID', type: 'VARCHAR2(50)', isPrimaryKey: false, nullable: false },
      ],
      relations: [{ field: 'CONTRACT_ID', targetTable: 'CM_CONTRACT', kind: 'many-to-one' }],
    });
  });
});
