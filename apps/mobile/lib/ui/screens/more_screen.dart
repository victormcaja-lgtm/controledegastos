import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme.dart';
import '../widgets.dart';

const _items = [
  ('/contas', 'Contas fixas', 'Seguro, internet, rações… e o que está pendente'),
  ('/posso-comprar', 'Posso comprar?', 'Veja o impacto de uma compra antes de fazer'),
  ('/cartoes', 'Cartões', 'Faturas e compras parceladas'),
  ('/guardar', 'Metas', 'Dinheiro guardado para objetivos'),
  ('/parcelas', 'Parcelas', 'Dívidas antigas e como movê-las para Contas'),
  ('/diario', 'Saldo dia a dia', 'O saldo ao fim de cada dia, passado e futuro'),
  ('/ajustes', 'Ajustes', 'Saldo inicial, entradas fixas, categorias e conta'),
];

/// O que não está nas abas, num lugar só (a administração fica no site).
class MoreScreen extends ConsumerWidget {
  const MoreScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => PageBody(
        children: [
          const PageTitle('Mais'),
          GranaCard(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            child: Column(
              children: [
                for (final (index, (path, title, description)) in _items.indexed)
                  ListRow(
                    last: index == _items.length - 1,
                    child: InkWell(
                      onTap: () => context.go(path),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(title, style: body(size: 14, weight: FontWeight.w500)),
                                Text(
                                  description,
                                  overflow: TextOverflow.ellipsis,
                                  style: body(size: 12, color: GranaColors.muted),
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.chevron_right_rounded, color: GranaColors.muted),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      );
}
