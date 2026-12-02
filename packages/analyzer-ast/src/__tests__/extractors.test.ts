import { describe, expect, it } from 'vitest';
import { JavaSpringLanguageExtractor } from '../extractors/java-spring-extractor.js';
import { TypeScriptLanguageExtractor } from '../extractors/typescript-extractor.js';

describe('Language Extractors', () => {
  it('extracts import bindings, route callbacks, table hints, and pattern tags in TypeScript', async () => {
    const extractor = new TypeScriptLanguageExtractor();
    const res = await extractor.extract(
      'src/orders/order-controller.ts',
      `import axios from 'axios';
import { createOrder, type OrderInput } from './order-service.js';
import { z } from 'zod';

export function registerOrderRoutes(app: { post: (path: string, fn: unknown) => void }) {
  app.post('/orders', createOrder);
  const raw = 'SELECT * FROM orders';
  return axios.post('/orders', raw);
}
`,
    );

    expect(res.importBindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ specifier: 'axios', importedNames: ['axios'] }),
        expect.objectContaining({
          specifier: './order-service.js',
          importedNames: ['createOrder', 'OrderInput'],
        }),
        expect.objectContaining({ specifier: 'zod', importedNames: ['z'] }),
      ]),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::POST /orders',
      }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'CALLS',
        targetId: 'createOrder',
      }),
    );
    expect(res.tableHints).toContain('orders');
    expect(res.patternTags).toEqual(expect.arrayContaining(['http:axios', 'validation:zod']));
  });

  it('extracts Spring routes, DI calls, and entity table hints in Java', async () => {
    const extractor = new JavaSpringLanguageExtractor();
    const res = await extractor.extract(
      'src/main/java/com/example/OrderController.java',
      `package com.example;
import com.example.OrderService;
import org.springframework.web.bind.annotation.GetMapping;

public class OrderController {
  private final OrderService orderService;

  @GetMapping("/api/orders")
  public String listOrders() {
    return orderService.findAllOrders();
  }
}
`,
    );

    expect(res.roleTag).toBe('controller');
    expect(res.edges).toContainEqual(
      expect.objectContaining({ edgeType: 'EXPOSES_ROUTE', targetId: 'route::GET /api/orders' }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({ edgeType: 'CALLS', targetId: 'findAllOrders' }),
    );
    expect(res.importBindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ specifier: 'com.example.OrderService', importedNames: ['OrderService'] }),
      ]),
    );
  });

  it('combines class-level @RequestMapping prefixes and extracts JpaRepository entity hints in Java', async () => {
    const extractor = new JavaSpringLanguageExtractor();

    const controllerRes = await extractor.extract(
      'src/main/java/com/example/WorkflowController.java',
      `package com.example;
@RestController
@RequestMapping("/v1/workflows")
public class WorkflowController {
  @PostMapping("/approve")
  public void approve() {}
}
`,
    );
    expect(controllerRes.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::POST /v1/workflows/approve',
      }),
    );

    const repoRes = await extractor.extract(
      'src/main/java/com/example/OrderRepository.java',
      `package com.example;
public interface OrderRepository extends JpaRepository<OrderEntity, Long> {}
`,
    );
    expect(repoRes.roleTag).toBe('persistence');
    expect(repoRes.tableHints).toContain('OrderEntity');
  });
});
