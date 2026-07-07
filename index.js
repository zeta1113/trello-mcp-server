#!/usr/bin/env node
/**
 * Trello MCP Server
 *
 * Trello REST API(https://developer.atlassian.com/cloud/trello/rest/)를 감싸서
 * Claude Desktop / Claude Code 등 MCP 클라이언트에서 Trello 보드/리스트/카드를
 * 조회하고 생성/수정할 수 있게 해주는 MCP 서버입니다.
 *
 * 인증 정보(API Key, Token)는 반드시 환경 변수로 주입하세요.
 * 절대 코드에 하드코딩하거나 저장소에 커밋하지 마세요.
 *
 *   TRELLO_API_KEY  - https://trello.com/app-key 에서 발급
 *   TRELLO_TOKEN    - 위 페이지의 "Token" 링크를 통해 발급 (계정 권한 위임)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_KEY = process.env.TRELLO_API_KEY;
const TOKEN = process.env.TRELLO_TOKEN;
const BASE_URL = "https://api.trello.com/1";

if (!API_KEY || !TOKEN) {
  console.error(
    "[trello-mcp-server] TRELLO_API_KEY / TRELLO_TOKEN 환경 변수가 설정되어 있지 않습니다.\n" +
      "https://trello.com/app-key 에서 API Key와 Token을 발급받아 설정해주세요."
  );
}

/** Trello API에 요청을 보내는 공통 헬퍼 */
async function trelloFetch(path, { method = "GET", params = {}, body } = {}) {
  const url = new URL(`${BASE_URL}${path}`);
  url.searchParams.set("key", API_KEY ?? "");
  url.searchParams.set("token", TOKEN ?? "");
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }

  const res = await fetch(url.toString(), {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }

  if (!res.ok) {
    throw new Error(
      `Trello API error ${res.status}: ${
        typeof json === "string" ? json : JSON.stringify(json)
      }`
    );
  }
  return json;
}

function toolResult(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err) {
  return {
    isError: true,
    content: [{ type: "text", text: `오류: ${err.message ?? String(err)}` }],
  };
}

const server = new McpServer({
  name: "trello-mcp-server",
  version: "1.0.0",
});

// ---------- 조회(Read) 도구 ----------

server.tool(
  "trello_list_boards",
  "현재 인증된 사용자가 접근 가능한 모든 Trello 보드 목록을 가져옵니다.",
  {},
  async () => {
    try {
      const boards = await trelloFetch("/members/me/boards", {
        params: { fields: "name,id,url,closed,dateLastActivity" },
      });
      return toolResult(boards);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_get_board",
  "특정 보드의 상세 정보를 가져옵니다.",
  { boardId: z.string().describe("Trello 보드 ID 또는 shortLink") },
  async ({ boardId }) => {
    try {
      const board = await trelloFetch(`/boards/${boardId}`, {
        params: { fields: "name,id,url,desc,closed" },
      });
      return toolResult(board);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_list_lists",
  "보드 안에 있는 리스트(칸반 컬럼) 목록을 가져옵니다.",
  { boardId: z.string().describe("Trello 보드 ID 또는 shortLink") },
  async ({ boardId }) => {
    try {
      const lists = await trelloFetch(`/boards/${boardId}/lists`, {
        params: { fields: "name,id,closed,pos" },
      });
      return toolResult(lists);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_list_cards_in_list",
  "특정 리스트(컬럼) 안에 있는 카드 목록을 가져옵니다.",
  { listId: z.string().describe("Trello 리스트 ID") },
  async ({ listId }) => {
    try {
      const cards = await trelloFetch(`/lists/${listId}/cards`, {
        params: { fields: "name,id,due,desc,url,idList,labels,closed" },
      });
      return toolResult(cards);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_list_cards_in_board",
  "보드 전체의 카드 목록을 가져옵니다 (모든 리스트 포함).",
  { boardId: z.string().describe("Trello 보드 ID 또는 shortLink") },
  async ({ boardId }) => {
    try {
      const cards = await trelloFetch(`/boards/${boardId}/cards`, {
        params: { fields: "name,id,due,desc,url,idList,labels,closed" },
      });
      return toolResult(cards);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_get_card",
  "특정 카드의 상세 정보를 가져옵니다.",
  { cardId: z.string().describe("Trello 카드 ID") },
  async ({ cardId }) => {
    try {
      const card = await trelloFetch(`/cards/${cardId}`);
      return toolResult(card);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_search",
  "키워드로 카드/보드를 검색합니다 (Trello 통합 검색).",
  { query: z.string().describe("검색어") },
  async ({ query }) => {
    try {
      const result = await trelloFetch("/search", {
        params: { query, modelTypes: "cards,boards" },
      });
      return toolResult(result);
    } catch (e) {
      return errorResult(e);
    }
  }
);

// ---------- 생성/수정(Write) 도구 ----------

server.tool(
  "trello_create_card",
  "새 카드를 생성합니다.",
  {
    listId: z.string().describe("카드를 추가할 리스트 ID"),
    name: z.string().describe("카드 제목"),
    desc: z.string().optional().describe("카드 설명(선택)"),
    due: z
      .string()
      .optional()
      .describe("마감일, ISO 8601 형식 예: 2026-07-15T09:00:00.000Z (선택)"),
  },
  async ({ listId, name, desc, due }) => {
    try {
      const card = await trelloFetch("/cards", {
        method: "POST",
        params: { idList: listId, name, desc, due },
      });
      return toolResult(card);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_update_card",
  "기존 카드를 수정합니다 (제목/설명/마감일/보관 상태 등). 다른 리스트로 옮기려면 idList를 지정하세요.",
  {
    cardId: z.string().describe("수정할 카드 ID"),
    name: z.string().optional().describe("새 제목(선택)"),
    desc: z.string().optional().describe("새 설명(선택)"),
    due: z.string().optional().describe("새 마감일, ISO 8601 (선택)"),
    idList: z.string().optional().describe("이동시킬 리스트 ID (선택)"),
    closed: z
      .boolean()
      .optional()
      .describe("true로 설정하면 카드를 보관(archive) 처리 (선택)"),
  },
  async ({ cardId, ...fields }) => {
    try {
      const card = await trelloFetch(`/cards/${cardId}`, {
        method: "PUT",
        params: fields,
      });
      return toolResult(card);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_add_comment",
  "카드에 댓글을 추가합니다.",
  {
    cardId: z.string().describe("카드 ID"),
    text: z.string().describe("댓글 내용"),
  },
  async ({ cardId, text }) => {
    try {
      const result = await trelloFetch(`/cards/${cardId}/actions/comments`, {
        method: "POST",
        params: { text },
      });
      return toolResult(result);
    } catch (e) {
      return errorResult(e);
    }
  }
);

server.tool(
  "trello_create_list",
  "보드에 새 리스트(컬럼)를 생성합니다.",
  {
    boardId: z.string().describe("보드 ID"),
    name: z.string().describe("리스트 이름"),
  },
  async ({ boardId, name }) => {
    try {
      const list = await trelloFetch("/lists", {
        method: "POST",
        params: { idBoard: boardId, name },
      });
      return toolResult(list);
    } catch (e) {
      return errorResult(e);
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[trello-mcp-server] MCP 서버가 stdio로 시작되었습니다.");
