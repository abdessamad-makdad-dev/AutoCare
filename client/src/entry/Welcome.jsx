import { ArrowRight, Bell, CalendarDays, CarFront, ListChecks } from 'lucide-react';
import { Link } from 'react-router';
import { EntryLayout } from './EntryLayout.jsx';
import hero from '../assets/entry-automotive.jpg';

const benefits = [
  { icon: CalendarDays, title: 'Réservation simple', description: 'Choisissez une prestation, un centre et le créneau qui vous convient.' },
  { icon: CarFront, title: 'Gestion des véhicules', description: 'Retrouvez les fiches de vos véhicules dans votre garage personnel.' },
  { icon: ListChecks, title: 'Suivi des prestations', description: 'Consultez l’avancement de l’intervention, de la réception à la fin des travaux.' },
  { icon: Bell, title: 'Notifications utiles', description: 'Retrouvez les confirmations et les mises à jour au même endroit.' },
];

export function Welcome() {
  return (
    <EntryLayout home>
      <section className="entry-hero" aria-labelledby="welcome-title">
        <img className="entry-hero-image" src={hero} alt="" fetchPriority="high" />
        <div className="entry-hero-copy">
          <h1 id="welcome-title">L’entretien auto,<br /><span>en toute maîtrise.</span></h1>
          <p>Réservez vos prestations et suivez l’entretien de vos véhicules, depuis un seul espace.</p>
          <div className="entry-hero-actions">
            <Link className="entry-action entry-action-mint" to="/inscription">Commencer <ArrowRight size={19} aria-hidden="true" /></Link>
            <Link className="entry-action entry-action-ghost" to="/connexion">Se connecter</Link>
          </div>
        </div>
      </section>
      <section className="entry-benefits" aria-labelledby="benefits-title">
        <h2 id="benefits-title">Votre entretien, au quotidien</h2>
        <ul>
          {benefits.map(({ icon: Icon, title, description }) => <li key={title}>
            <span className="entry-benefit-icon"><Icon size={22} aria-hidden="true" /></span>
            <h3>{title}</h3><p>{description}</p>
          </li>)}
        </ul>
      </section>
    </EntryLayout>
  );
}
