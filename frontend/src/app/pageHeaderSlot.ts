import { createContext } from 'react';

/**
 * The place in the application header where the page puts its title, sections and actions. `null` outside the shell
 * (and on its first render): the page header then stands above the content.
 */
export const PageHeaderSlot = createContext<HTMLElement | null>(null);
