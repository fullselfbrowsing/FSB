import { Injectable, signal } from '@angular/core';

/* The plane in focus on the depth page that is open, for things outside the page
   that follow it (the folding brand in the nav). DepthStageDirective writes it each
   time the engine reports a new plane and clears it when the page goes away; it
   stays null during prerender, where no engine runs. */
@Injectable({ providedIn: 'root' })
export class DepthStateService {
  readonly active = signal<number | null>(null);
}
