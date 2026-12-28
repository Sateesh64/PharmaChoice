import type { RequestHandler, Response } from 'express';
import { listServiceAreas } from '../repositories/area.repository.js';
import * as medicines from '../services/medicine.service.js';
import type { Dependencies } from '../types/dependencies.js';
import { sendData } from '../utils/respond.js';
import type { MedicineQuery } from '../validators/customer.validator.js';

const medicineId = (res: Response) => (res.locals.input.params as { medicineId: string }).medicineId;

export const catalogueController = (dependencies: Dependencies) =>
  ({
    search: async (_req, res) => {
      const { cursor, limit, ...filter } = res.locals.input.query as MedicineQuery;
      const { items, nextCursor } = await medicines.search(dependencies, filter, cursor, limit);
      sendData(res, items, { nextCursor });
    },
    suggest: async (_req, res) => sendData(res, await medicines.suggest(dependencies, (res.locals.input.query as { q: string }).q)),
    get: async (_req, res) => sendData(res, await medicines.get(dependencies, medicineId(res))),
    alternatives: async (_req, res) => sendData(res, await medicines.getAlternatives(dependencies, medicineId(res))),
    image: async (_req, res) => {
      const link = await medicines.getImageLink(dependencies, medicineId(res));
      // The website may be on another address than the API, and shows the picture in its pages.
      res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Cache-Control': 'public, max-age=60' }).redirect(302, link);
    },
    categories: async (_req, res) => sendData(res, await medicines.getCategories(dependencies)),
    areas: async (_req, res) => {
      const areas = await listServiceAreas(dependencies.db);
      sendData(res, areas.map(({ id: _id, ...area }) => area));
    },
  }) satisfies Record<string, RequestHandler>;
