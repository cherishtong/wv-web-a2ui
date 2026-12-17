export type A2uiWireMessage = Record<string, any>;

export interface SurfaceSnapshot {
  surfaceId: string;
  catalogId: string;
  version: number;
  revision: number;
  seq: number;
  components: A2uiWireMessage[];
  data: Record<string, unknown>;
}

export interface ServerEnvelope {
  seq: number;
  revision: number;
  causedBy?: string;
  messages?: A2uiWireMessage[];
  snapshot?: SurfaceSnapshot;
}

export interface ActionRequest {
  actionId: string;
  surfaceId: string;
  name: string;
  context: Record<string, unknown>;
  baseRevision: number;
  clientTime: number;
}

export type ActionResponse =
  | { ok: true; actionId: string; revision: number; seq: number }
  | {
      ok: false;
      actionId?: string;
      error: { code: string; message: string };
      snapshot?: SurfaceSnapshot;
    };

export interface ActionCatalogEntry {
  action_name: string;
  tool_name: string | null;
  arg_map: Record<string, string>;
  optimistic_key: string | null;
  refresh: string[];
}
