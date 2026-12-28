import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:grana_mobile/application/session.dart';
import 'package:grana_mobile/core/categories.dart';
import 'package:grana_mobile/core/dates.dart';
import 'package:grana_mobile/data/api_client.dart';
import 'package:grana_mobile/data/models.dart';
import 'package:grana_mobile/data/token_store.dart';
import 'package:grana_mobile/main.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Category cat(String id, String name, String kind, {String? parentId, bool archived = false}) => Category(
      id: id,
      name: name,
      color: '#5b7a6b',
      kind: kind,
      isSystem: true,
      archivedAt: archived ? '2026-01-01T00:00:00.000Z' : null,
      parentId: parentId,
    );

final categories = [
  cat('comida', 'Comida', 'EXPENSE'),
  cat('fixos', 'Gastos fixos', 'EXPENSE'),
  cat('seguro', 'Seguro', 'EXPENSE', parentId: 'fixos'),
  cat('internet', 'Internet', 'EXPENSE', parentId: 'fixos'),
  cat('velha', 'Lazer', 'EXPENSE', archived: true),
  cat('fixa', 'Entrada fixa', 'INCOME'),
];

/// API falsa: sessão válida, saldo configurado e um mês com contas pendentes.
MockClient fakeApi() => MockClient((request) async {
      http.Response ok(Object body, {Map<String, String> headers = const {}}) => http.Response(jsonEncode(body), 200,
          headers: {'content-type': 'application/json; charset=utf-8', ...headers});
      final today = localTodayISO();
      final month = today.substring(0, 7);
      switch (request.url.path) {
        case '/api/auth/refresh':
          return http.Response('{"statusCode":401,"code":"UNAUTHORIZED","message":"Sessão inválida."}', 401);
        case '/api/auth/login':
          return ok(
            {
              'accessToken': 'a',
              'expiresIn': 900,
              'user': {
                'id': 'u1',
                'name': 'Ana',
                'email': 'ana@grana.app',
                'role': 'USER',
                'status': 'ACTIVE',
                'mustChangePassword': false,
                'createdAt': '2026-10-01T00:00:00.000Z',
              },
            },
            headers: {'set-cookie': 'grana_refresh_token=r1; Path=/api/auth; HttpOnly'},
          );
        case '/api/cashflow':
          return ok({
            'configured': true,
            'today': today,
            'openingDate': '$month-01',
            'from': '$month-01',
            'to': lastDayOfMonthISO(today),
            'todayBalanceCents': 250000,
            'endOfMonthCents': 180000,
            'lowest': null,
            'firstNegativeDate': null,
            'dailyAverageCents': 0,
            'overdueBills': <Object>[],
            'pendingIncomes': <Object>[],
            'days': <Object>[],
            'months': <Object>[],
            'currentMonth': {
              'month': month,
              'label': 'Mês atual',
              'incomeCents': 400000,
              'expenseCents': 150000,
              'savedCents': 0,
              'expectedIncomeCents': 0,
              'obligationsCents': 30000,
              'freeCents': 220000,
              'daysLeft': 10,
              'dailyAllowanceCents': 22000,
              'closingCents': 180000,
              'status': 'GREEN',
              'pendingPayments': [
                {
                  'kind': 'BILL',
                  'refId': 'b1',
                  'month': month,
                  'name': 'Internet',
                  'dueDate': lastDayOfMonthISO(today),
                  'amountCents': 30000,
                  'late': false,
                },
              ],
            },
          });
        case '/api/reports/spending':
          return ok({
            'month': month,
            'monthLabel': 'Mês atual',
            'totalCents': 150000,
            'previousTotalCents': 0,
            'averageTotalCents': null,
            'groups': [
              {
                'categoryId': 'comida',
                'name': 'Comida',
                'color': '#5b7a6b',
                'totalCents': 150000,
                'percent': 100,
                'previousCents': 0,
                'averageCents': null,
                'deltaCents': null,
                'increased': false,
                'children': <Object>[],
              },
            ],
            'increases': <Object>[],
            'trend': <Object>[],
            'summary': 'Ainda não há meses anteriores para comparar.',
          });
        case '/api/settings':
          return ok({
            'overspendAlerts': true,
            'weeklySummary': true,
            'roundCents': false,
            'autoDarkMode': false,
            'showDailyAllowance': true,
            'openingBalanceCents': 0,
            'openingDate': '$month-01',
            'dailyBudgetCents': null,
            'comfortMarginPercent': 20,
          });
      }
      return http.Response('{}', 404);
    });

void main() {
  group('categorias em grupo', () {
    test('agrupa os itens sob o grupo e esconde as arquivadas', () {
      final groups = groupCategories(categories, 'EXPENSE');
      expect([for (final g in groups) g.category.name], ['Comida', 'Gastos fixos']);
      expect([for (final c in groups[1].children) c.name], ['Seguro', 'Internet']);
    });

    test('mantém a arquivada do lançamento sendo editado', () {
      final groups = groupCategories(categories, 'EXPENSE', keepId: 'velha');
      expect(groups.map((g) => g.category.name), contains('Lazer'));
    });

    test('mostra o caminho do item', () {
      expect(categoryPath(categories[2], categories), 'Gastos fixos · Seguro');
      expect(categoryPath(categories[0], categories), 'Comida');
    });
  });

  testWidgets('a Home mostra o termômetro, quanto posso gastar por dia e as contas pendentes', (tester) async {
    tester.view.physicalSize = const Size(390 * 3, 1400 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);

    final tokens = MemoryRefreshTokenStore();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          tokenStoreProvider.overrideWithValue(tokens),
          apiClientProvider.overrideWithValue(ApiClient(baseUrl: 'http://api', tokens: tokens, httpClient: fakeApi())),
        ],
        child: const GranaApp(),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), 'ana@grana.app');
    await tester.enterText(find.byType(TextField).at(1), 'SenhaBoa123');
    await tester.tap(find.text('Entrar').last);
    await tester.pumpAndSettle();

    expect(find.text('Dinheiro rendendo'), findsOneWidget);
    expect(find.text('VOCÊ PODE GASTAR'), findsOneWidget);
    expect(find.text('R\$ 220,00'), findsOneWidget);
    expect(find.text('Contas pendentes'), findsOneWidget);
    expect(find.text('Paguei'), findsOneWidget);
    expect(find.text('Comida'), findsOneWidget, reason: 'onde mais gastei');
    for (final tab in ['Início', 'Extrato', 'Lançar', 'Previsão', 'Gastos']) {
      expect(find.text(tab), findsWidgets, reason: 'aba $tab');
    }
  });
}
