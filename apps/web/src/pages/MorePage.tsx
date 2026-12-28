import { Link } from 'react-router-dom';
import { Card } from '@/components/atoms/Card';
import { useAuthStore } from '@/application/auth/auth.store';

const ITEMS = [
  {
    to: '/contas',
    title: 'Contas fixas',
    description: 'Seguro, internet, rações… e o que está pendente',
  },
  {
    to: '/posso-comprar',
    title: 'Posso comprar?',
    description: 'Veja o impacto de uma compra antes de fazer',
  },
  { to: '/cartoes', title: 'Cartões', description: 'Faturas e compras parceladas' },
  { to: '/guardar', title: 'Metas', description: 'Dinheiro guardado para objetivos' },
  {
    to: '/parcelas',
    title: 'Parcelas',
    description: 'Dívidas antigas e como movê-las para Contas',
  },
  {
    to: '/diario',
    title: 'Saldo dia a dia',
    description: 'O saldo ao fim de cada dia, passado e futuro',
  },
  {
    to: '/ajustes',
    title: 'Ajustes',
    description: 'Saldo inicial, entradas fixas, categorias e conta',
  },
] as const;

/** O que não está nas abas, num lugar só. */
export function MorePage() {
  const user = useAuthStore((state) => state.user);
  return (
    <div className="px-5 pt-[22px] pb-6">
      <h1 className="mb-4 font-display text-[22px] font-bold tracking-[-0.02em]">Mais</h1>
      <Card padding="sm">
        <ul>
          {ITEMS.map((item) => (
            <li key={item.to} className="border-b border-line-soft last:border-0">
              <Link to={item.to} className="flex items-center gap-3 px-1 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.title}</span>
                  <span className="block truncate text-[12px] text-muted">{item.description}</span>
                </span>
                <span aria-hidden className="text-muted">
                  ›
                </span>
              </Link>
            </li>
          ))}
          {user?.role === 'ADMIN' && (
            <li>
              <Link to="/admin/usuarios" className="flex items-center gap-3 px-1 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">Usuários</span>
                  <span className="block truncate text-[12px] text-muted">
                    Administração das contas
                  </span>
                </span>
                <span aria-hidden className="text-muted">
                  ›
                </span>
              </Link>
            </li>
          )}
        </ul>
      </Card>
    </div>
  );
}
