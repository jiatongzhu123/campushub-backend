import { expect, test } from "@playwright/test";
import type { APIRequestContext, APIResponse, Page, Response, TestInfo } from "@playwright/test";
import type { AuthSession, ReservationResponse, Resource } from "../shared/types/api";

interface ResourceNames {
  room: string;
  printer: string;
}

interface BookingWindow {
  startValue: string;
  endValue: string;
  startTime: string;
  endTime: string;
}

interface BrowserFixtures {
  page: Page;
  request: APIRequestContext;
}

const namesByProject: Record<string, ResourceNames> = {
  chromium: { room: "Study Room 302", printer: "3D Printer A" },
  firefox: { room: "Study Room 303", printer: "3D Printer B" },
  webkit: { room: "Study Room 304", printer: "3D Printer C" },
};

test.beforeEach(async ({ request }: { request: APIRequestContext }): Promise<void> => {
  const response: APIResponse = await request.delete("http://127.0.0.1:3000/__e2e/reservations");
  expect(response.status()).toBe(204);
});

function namesForProject(testInfo: TestInfo): ResourceNames {
  const names: ResourceNames | undefined = namesByProject[testInfo.project.name];
  if (names === undefined) {
    throw new Error(`No E2E resource fixtures for ${testInfo.project.name}.`);
  }
  return names;
}

async function resourceByName(request: APIRequestContext, name: string): Promise<Resource> {
  const response: APIResponse = await request.get("/api/v1/resources");
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  expect(Array.isArray(body)).toBe(true);
  const resource: Resource | undefined = (body as Resource[]).find(
    (item: Resource): boolean => item.name === name,
  );
  expect(resource).toBeDefined();
  if (resource === undefined) {
    throw new Error(`E2E resource fixture ${name} was not seeded.`);
  }
  expect(resource.isAvailable).toBe(true);
  return resource;
}

async function tomorrowWindow(page: Page, hour: number): Promise<BookingWindow> {
  return page.evaluate((targetHour: number): BookingWindow => {
    const start: Date = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(targetHour, 0, 0, 0);
    const end: Date = new Date(start);
    end.setHours(targetHour + 1, 0, 0, 0);
    const localDate: string = [
      start.getFullYear(),
      String(start.getMonth() + 1).padStart(2, "0"),
      String(start.getDate()).padStart(2, "0"),
    ].join("-");
    return {
      startValue: `${localDate}T${String(targetHour).padStart(2, "0")}:00`,
      endValue: `${localDate}T${String(targetHour + 1).padStart(2, "0")}:00`,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
    };
  }, hour);
}

async function selectResource(page: Page, name: string): Promise<void> {
  const card = page.getByRole("article").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Select resource" }).click();
  await expect(card.getByRole("button", { name: "Selected" })).toBeVisible();
}

function testPassword(): string {
  const password: string | undefined = process.env.CAMPUSHUB_E2E_PASSWORD;
  if (password === undefined) {
    throw new Error("Missing isolated Playwright credentials.");
  }
  return password;
}

async function enterUser(page: Page, userId: string): Promise<AuthSession> {
  await page.getByLabel("User ID", { exact: true }).fill(userId);
  await page.getByLabel("Password", { exact: true }).fill(testPassword());
  const loginResponse: Promise<Response> = page.waitForResponse(
    (response: Response): boolean => response.url().endsWith("/api/v1/auth/login"),
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const response: Response = await loginResponse;
  expect(response.status()).toBe(200);
  await expect(page.getByText(`Signed in as ${userId}`)).toBeVisible();
  return (await response.json()) as AuthSession;
}

async function enterWindow(page: Page, window: BookingWindow): Promise<void> {
  await page.getByLabel("Start date and time").fill(window.startValue);
  await page.getByLabel("End date and time").fill(window.endValue);
}

async function reservationsForUser(request: APIRequestContext, session: AuthSession): Promise<unknown> {
  const response: APIResponse = await request.get(`/api/v1/reservations/user/${encodeURIComponent(session.userId)}`, {
    headers: { Authorization: "Bearer " + session.accessToken },
  });
  expect(response.status()).toBe(200);
  return response.json() as Promise<unknown>;
}

test("student reserves an available study room", async ({ page, request }: BrowserFixtures, testInfo: TestInfo): Promise<void> => {
  const resource: Resource = await resourceByName(request, namesForProject(testInfo).room);
  const userId: string = `room-student-${testInfo.project.name}`;
  const window: BookingWindow = await tomorrowWindow(page, 10);

  await page.goto("/");
  await page.getByRole("group", { name: "Filter resources by type" })
    .getByRole("button", { name: "Rooms" }).click();
  await selectResource(page, resource.name);
  const session: AuthSession = await enterUser(page, userId);
  await enterWindow(page, window);

  const createResponsePromise: Promise<Response> = page.waitForResponse(
    (response: Response): boolean =>
      response.url().endsWith("/api/v1/reservations") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Request booking" }).click();
  const createResponse: Response = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  const createdBody: unknown = await createResponse.json();
  expect(createdBody).toEqual(expect.objectContaining({
    id: expect.any(String), resourceId: resource.id, userId,
    startTime: window.startTime, endTime: window.endTime, status: "PENDING",
  }));
  const created: ReservationResponse = createdBody as ReservationResponse;

  await expect(page.getByRole("status").getByText("Booking created. It now appears in My Bookings.")).toBeVisible();
  const bookings = page.getByRole("region", { name: "My Bookings" });
  await expect(bookings).toBeVisible();
  const bookingCard = bookings.getByRole("listitem").filter({ hasText: `Resource ID: ${resource.id}` });
  await expect(bookingCard).toBeVisible();
  await expect(bookingCard.getByText(`Resource ID: ${resource.id}`)).toBeVisible();
  await expect(bookingCard.getByText("PENDING", { exact: true })).toBeVisible();
  const expectedTimeRange: string = await page.evaluate((times: BookingWindow): string => {
    const options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
    return `${new Date(times.startTime).toLocaleString(undefined, options)} to ${new Date(times.endTime).toLocaleString(undefined, options)}`;
  }, window);
  await expect(bookingCard).toContainText(expectedTimeRange);

  expect(await reservationsForUser(request, session)).toEqual([
    expect.objectContaining({ id: created.id, resourceId: resource.id, userId, status: "PENDING" }),
  ]);
  await bookingCard.getByRole("button", { name: "Cancel reservation" }).click();
  await expect(bookings.getByText("CANCELLED", { exact: true })).toBeVisible();
});

test("student cancellation persists and releases the same booking slot", async ({ page, request }: BrowserFixtures, testInfo: TestInfo): Promise<void> => {
  const resource: Resource = await resourceByName(request, namesForProject(testInfo).room);
  const userId: string = "room-student-" + testInfo.project.name;
  const window: BookingWindow = await tomorrowWindow(page, 10);
  const booking = { resourceId: resource.id, userId, startTime: window.startTime, endTime: window.endTime };

  await page.goto("/");
  const session: AuthSession = await enterUser(page, userId);
  const headers = { Authorization: "Bearer " + session.accessToken };
  const seededResponse: APIResponse = await request.post("/api/v1/reservations", { data: booking, headers });
  expect(seededResponse.status()).toBe(201);
  const seeded: ReservationResponse = (await seededResponse.json()) as ReservationResponse;

  const bookings = page.getByRole("region", { name: "My Bookings" });
  await bookings.getByRole("button", { name: "Refresh bookings" }).click();
  const pendingCard = bookings.getByRole("listitem").filter({ hasText: "Resource ID: " + resource.id });
  await expect(pendingCard.getByText("PENDING", { exact: true })).toBeVisible();
  const cancelPath: string = "/api/v1/reservations/" + seeded.id + "/cancel";
  const [cancelResponse] = await Promise.all([
    page.waitForResponse((response: Response): boolean =>
      new URL(response.url()).pathname === cancelPath && response.request().method() === "PATCH"),
    pendingCard.getByRole("button", { name: "Cancel reservation" }).click(),
  ]);
  expect(cancelResponse.status()).toBe(200);
  expect(await cancelResponse.json()).toMatchObject({ id: seeded.id, status: "CANCELLED" });
  await expect(bookings.getByRole("status").filter({
    hasText: "Reservation cancelled successfully.",
  })).toBeVisible();
  await expect(bookings.getByRole("heading", { name: "Active bookings" })).toHaveCount(0);

  await page.reload();
  const renewedSession: AuthSession = await enterUser(page, userId);
  await expect(bookings.getByRole("heading", { name: "Cancelled bookings" })).toBeVisible();
  await expect(bookings.getByText("CANCELLED", { exact: true })).toBeVisible();
  await expect(bookings.getByRole("button", { name: "Cancel reservation" })).toHaveCount(0);
  expect(await reservationsForUser(request, renewedSession)).toEqual([
    expect.objectContaining({ id: seeded.id, status: "CANCELLED" }),
  ]);

  const rebookedResponse: APIResponse = await request.post("/api/v1/reservations", {
    data: booking, headers: { Authorization: "Bearer " + renewedSession.accessToken },
  });
  expect(rebookedResponse.status()).toBe(201);
  const rebooked: ReservationResponse = (await rebookedResponse.json()) as ReservationResponse;
  expect(rebooked.id).not.toBe(seeded.id);
  expect(rebooked).toMatchObject({ ...booking, status: "PENDING" });
  await bookings.getByRole("button", { name: "Refresh bookings" }).click();
  await expect(bookings.getByText("PENDING", { exact: true })).toBeVisible();
  await expect(bookings.getByText("CANCELLED", { exact: true })).toBeVisible();
});

test("student receives a double-booking conflict for a 3D printer", async ({ page, request }: BrowserFixtures, testInfo: TestInfo): Promise<void> => {
  const resource: Resource = await resourceByName(request, namesForProject(testInfo).printer);
  const existingUserId: string = `existing-printer-student-${testInfo.project.name}`;
  const secondUserId: string = `second-printer-student-${testInfo.project.name}`;
  const window: BookingWindow = await tomorrowWindow(page, 14);

  const initialLogin: APIResponse = await request.post("/api/v1/auth/login", {
    data: { userId: existingUserId, password: testPassword() },
  });
  expect(initialLogin.status()).toBe(200);
  const initialSession: AuthSession = (await initialLogin.json()) as AuthSession;
  const initialResponse: APIResponse = await request.post("/api/v1/reservations", {
    headers: { Authorization: "Bearer " + initialSession.accessToken },
    data: {
      resourceId: resource.id,
      userId: existingUserId,
      startTime: window.startTime,
      endTime: window.endTime,
    },
  });
  expect(initialResponse.status()).toBe(201);
  const initialBody: unknown = await initialResponse.json();
  expect(initialBody).toEqual(expect.objectContaining({
    resourceId: resource.id, userId: existingUserId,
    startTime: window.startTime, endTime: window.endTime, status: "PENDING",
  }));

  await page.goto("/");
  await page.getByRole("group", { name: "Filter resources by type" })
    .getByRole("button", { name: "Equipment" }).click();
  await selectResource(page, resource.name);
  const secondSession: AuthSession = await enterUser(page, secondUserId);
  await enterWindow(page, window);

  const conflictResponsePromise: Promise<Response> = page.waitForResponse(
    (response: Response): boolean =>
      response.url().endsWith("/api/v1/reservations") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Request booking" }).click();
  const conflictResponse: Response = await conflictResponsePromise;
  expect(conflictResponse.status()).toBe(409);
  expect(await conflictResponse.json()).toEqual({
    code: "DOUBLE_BOOKING",
    message: "Resource is already reserved for this time slot.",
  });
  await expect(page.getByRole("alert").getByText(
    "This resource is already reserved for that time window. Choose different times and try again.",
  )).toBeVisible();
  await expect(page.getByText("You have no bookings.")).toBeVisible();

  expect(await reservationsForUser(request, secondSession)).toEqual([]);
  expect(await reservationsForUser(request, initialSession)).toEqual([
    expect.objectContaining({ resourceId: resource.id, userId: existingUserId, status: "PENDING" }),
  ]);
});
