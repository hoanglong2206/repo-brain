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
});
