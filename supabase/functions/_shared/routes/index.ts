import type { Route } from '../types.ts'
import { accountRoutes } from './account.ts'
import { peopleRoutes } from './people.ts'
import { factRoutes } from './facts.ts'
import { linkRoutes } from './links.ts'
export const routes: Route[] = [...accountRoutes, ...peopleRoutes, ...factRoutes, ...linkRoutes]
