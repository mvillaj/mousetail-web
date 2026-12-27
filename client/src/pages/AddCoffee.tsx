import { useNavigate } from 'react-router-dom';
import { rememberAnswer } from '../lib/api';
import CoffeeForm from '../components/CoffeeForm';
import { coffeeRequests } from './coffeeRequests';

export default function AddCoffee() {
  const navigate = useNavigate();
  return (
    <CoffeeForm
      back={{ to: '/coffees', label: 'coffees' }}
      onSaved={(saved) => {
        rememberAnswer(coffeeRequests(saved.id).coffee, saved);
        // Straight to the new coffee, where the profile suggestion is. Back then skips the spent form.
        navigate(`/coffees/${saved.id}`, { replace: true });
      }}
    />
  );
}
