import type { Request, Response } from "express";
import HttpError = require("../errors/HttpError");
import type { ListPage } from "../types/reservation";

const limitMessage: string = "limit must be an integer from 1 to 100.";
const cursorMessage: string = "after must be a valid cursor from a preceding page.";
const queryFields: ReadonlyMap<string, string> = new Map([
  ["limit", limitMessage], ["after", cursorMessage],
]);

function readPage(query: Request["query"]): ListPage | undefined {
  const { limit, after } = query;
  if (limit === undefined && after === undefined) {
    return undefined;
  }
  if (typeof limit !== "string" || !/^[1-9][0-9]{0,2}$/.test(limit) || Number(limit) > 100) {
    throw new HttpError(400, "VALIDATION_ERROR", limitMessage);
  }
  if (after !== undefined && (typeof after !== "string" || !/^[0-9a-f]{24}$/.test(after))) {
    throw new HttpError(400, "VALIDATION_ERROR", cursorMessage);
  }
  return after === undefined ? { limit: Number(limit) } : { limit: Number(limit), after };
}

function sendList<T extends { id: string }>(response: Response, results: T[], page: ListPage | undefined): void {
  const items: T[] = page === undefined ? results : results.slice(0, page.limit);
  if (items.length < results.length) {
    const last: T | undefined = items.at(-1);
    if (last !== undefined) {
      response.set("X-Next-Cursor", last.id);
    }
  }
  response.status(200).json(items);
}

export = { queryFields, readPage, sendList };
