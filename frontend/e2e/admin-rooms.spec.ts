import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openAdmin, signInAsAdmin } from "./admin";
import { readClinic } from "./clinic-state";

test("quản trị thêm, đóng và xoá phòng; phòng có bác sĩ thì không xoá được", async ({
  page,
  request,
}) => {
  await signInAsAdmin(page, request);
  const clinic = readClinic();
  const code = `P.E2E-${randomBytes(3).toString("hex")}`;

  await openAdmin(page, "phong-kham");
  const form = page.getByRole("region", { name: "Thêm phòng" });
  await form.getByLabel("Mã phòng").fill(code);
  await form.getByLabel("Tầng (không bắt buộc)").fill("3");
  await form.getByRole("button", { name: "Thêm phòng" }).click();
  await expect(form.getByRole("status")).toHaveText(`Đã thêm phòng ${code}.`);

  const rooms = page.getByRole("region", { name: "Danh sách phòng" });
  const added = rooms.getByRole("listitem").filter({ hasText: code });
  await expect(added).toContainText("Chưa có bác sĩ");
  // This run's room has its doctor: it can be closed, not deleted.
  const busy = rooms.getByRole("listitem").filter({ hasText: clinic.room.code });
  await expect(busy).toContainText("1 bác sĩ");
  await expect(busy.getByRole("button", { name: /^Xoá phòng/ })).toHaveCount(0);

  await rooms.getByRole("button", { name: `Đóng phòng ${code}` }).click();
  await expect(rooms.getByRole("status")).toHaveText(`Đã đóng phòng ${code}.`);
  await expect(added).toContainText("Đã đóng");

  await rooms.getByRole("button", { name: `Xoá phòng ${code}` }).click();
  await page
    .getByRole("dialog", { name: `Xoá phòng ${code}?` })
    .getByRole("button", { name: "Xoá phòng" })
    .click();
  await expect(rooms.getByRole("status")).toHaveText(`Đã xoá phòng ${code}.`);
  await expect(added).toHaveCount(0);
});
