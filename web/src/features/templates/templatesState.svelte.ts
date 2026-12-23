import type { PostButton, PostOptions } from "../../shared/types/studio";
import {
  deleteCustomTemplate,
  loadTemplates,
  saveCustomTemplate,
  type PostTemplate,
} from "./templatesStore";

export class TemplatesState {
  items = $state<PostTemplate[]>(loadTemplates());

  create(input: {
    name: string;
    category: string;
    description: string;
    contentJson: Record<string, unknown>;
    previewText: string;
    options: PostOptions;
    button: PostButton | null;
  }): void {
    saveCustomTemplate(input);
    this.items = loadTemplates();
  }

  remove(id: string): void {
    deleteCustomTemplate(id);
    this.items = loadTemplates();
  }
}
