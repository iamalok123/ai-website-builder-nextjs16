/** Fixed prompts for the generation eval. Keep ids stable so runs can be compared over time. */
export interface EvalCase {
    id: string;
    prompt: string;
    /** Collections the app is expected to persist through the CRUD server (checked loosely). */
    expectsData: boolean;
    /** Words that should appear somewhere in the generated UI code. */
    mustMention: string[];
}

export const EVAL_CASES: EvalCase[] = [
    { id: "florist-landing", prompt: "A landing page for a boutique florist in Lisbon with a seasonal bouquet showcase and an order enquiry form", expectsData: false, mustMention: ["bouquet"] },
    { id: "kanban", prompt: "A kanban task board with columns, priorities, due dates and the ability to add and move tasks", expectsData: true, mustMention: ["priority"] },
    { id: "expense-tracker", prompt: "Personal expense tracker with categories, monthly summary and a spending chart", expectsData: true, mustMention: ["categor"] },
    { id: "recipe-site", prompt: "Recipe collection site with search, filters by cuisine and a recipe detail view", expectsData: true, mustMention: ["recipe"] },
    { id: "saas-pricing", prompt: "Marketing site for a B2B analytics SaaS with hero, features, pricing tiers and FAQ", expectsData: false, mustMention: ["pricing"] },
    { id: "habit-tracker", prompt: "Habit tracker with daily check-ins, streaks and a weekly overview", expectsData: true, mustMention: ["streak"] },
    { id: "pomodoro", prompt: "A pomodoro timer with work/break sessions, sound toggle and session history", expectsData: false, mustMention: ["break"] },
    { id: "portfolio", prompt: "Portfolio for a product designer with case studies, about section and contact form", expectsData: false, mustMention: ["case stud"] },
    { id: "bookstore", prompt: "Online bookstore with catalogue, cart drawer and checkout summary", expectsData: true, mustMention: ["cart"] },
    { id: "crm-contacts", prompt: "Small CRM for managing contacts and deals with a pipeline view", expectsData: true, mustMention: ["deal"] },
    { id: "event-rsvp", prompt: "Event page for a tech meetup with schedule, speakers and RSVP form that saves attendees", expectsData: true, mustMention: ["speaker"] },
    { id: "weather-dash", prompt: "Weather dashboard with a city switcher, hourly and 7-day forecast using sample data", expectsData: true, mustMention: ["forecast"] },
];
