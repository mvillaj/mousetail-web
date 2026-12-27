import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { Coffee } from '@brewlab/shared';
import { rememberAnswer, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Banner } from '../components/ui';
import CoffeeForm from '../components/CoffeeForm';
import { coffeeRequests } from './coffeeRequests';

// Which page opened the editor, from link state. Null for a reload elsewhere or a typed address.
function openedFrom(state: unknown): 'shelf' | 'coffee' | null {
  if (typeof state !== 'object' || state === null || !('from' in state)) return null;
  return state.from === 'shelf' || state.from === 'coffee' ? state.from : null;
}

export default function EditCoffee() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const request = coffeeRequests(id).coffee;
  const coffee = useApi<Coffee>(request);
  const coffeePath = `/coffees/${encodeURIComponent(id)}`;
  const from = openedFrom(location.state);

  if (coffee.error) return <Banner kind="bad">Couldn't open the coffee: {coffee.error}</Banner>;
  if (!coffee.data) return <p className="faint">Loading…</p>;
  // Someone else's coffee can be read but not changed.
  if (coffee.data.ownerId !== user?.id) return <Navigate to={coffeePath} replace />;

  return (
    <CoffeeForm
      existing={coffee.data}
      back={
        from === 'shelf'
          ? { to: '/coffees', label: 'coffees' }
          : { to: coffeePath, label: coffee.data.name }
      }
      onSaved={(saved) => {
        rememberAnswer(request, saved);
        // Back to where it was opened, rather than stacking a second copy on history.
        if (from) navigate(-1);
        else navigate(coffeePath, { replace: true });
      }}
    />
  );
}
