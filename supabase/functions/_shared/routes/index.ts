import type { Route } from '../types.ts'
import { accountRoutes } from './account.ts'
import { peopleRoutes } from './people.ts'
export const routes: Route[] = [...accountRoutes, ...peopleRoutes]
