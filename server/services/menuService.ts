import { validateMenuItemInput, validateMenuItemUpdateInput } from '../../shared/validation.js';
import type { MenuItem } from '../../shared/types.js';
import type { MenuRepository } from '../db/repository.js';
import { DEMO_MENU_SPECS } from '../db/seed.js';
import { ValidationError } from './orderService.js';

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class MenuService {
  constructor(private readonly repo: MenuRepository) {}

  async listMenu(options: { date?: string; onlyAvailable?: boolean } = {}): Promise<MenuItem[]> {
    return this.repo.listMenuItems(options);
  }

  async createMenuItem(rawInput: unknown): Promise<MenuItem> {
    const validation = validateMenuItemInput(rawInput);
    if (!validation.valid) {
      throw new ValidationError(validation.message, validation.errors);
    }
    return this.repo.create(validation.data, 'ADMIN');
  }

  async updateMenuItem(id: string, rawInput: unknown): Promise<MenuItem> {
    const validation = validateMenuItemUpdateInput(rawInput);
    if (!validation.valid) {
      throw new ValidationError(validation.message, validation.errors);
    }

    const updated = await this.repo.update(id, validation.data);
    if (!updated) {
      throw new NotFoundError(`Menu item "${id}" was not found.`);
    }
    return updated;
  }

  async ensureDemoMenuSeeded(): Promise<void> {
    const existing = await this.repo.listMenuItems();
    if (existing.length === 0) {
      for (const spec of DEMO_MENU_SPECS) {
        await this.repo.create(spec, 'DEMO');
      }
    }
  }

  async seedDemoMenu(): Promise<MenuItem[]> {
    await this.repo.clearDemoItems();
    const created: MenuItem[] = [];
    for (const spec of DEMO_MENU_SPECS) {
      created.push(await this.repo.create(spec, 'DEMO'));
    }
    return created;
  }
}
