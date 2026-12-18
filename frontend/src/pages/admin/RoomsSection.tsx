import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createRoom,
  deleteRoom,
  fetchAdminSpecialties,
  fetchRooms,
  updateRoom,
} from "../../api/clinic";
import { describeError } from "../../api/client";
import { ErrorBanner, StatusBanner } from "../../components/Banners";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FormDialog } from "../../components/FormDialog";
import { ClipboardListIcon, MedicalCrossIcon } from "../../components/Icons";
import { roomLabel } from "../../labels";
import type { Room, RoomInput, RoomUpdate, Specialty } from "../../types";

/** The clinic's rooms: added here, given to doctors in the Bác sĩ section. A room that has
 * doctors can be closed, which takes it out of the choices for new doctors, but not deleted. */
export function RoomsSection(): ReactNode {
  const roomsQuery = useQuery({ queryKey: ["admin-rooms"], queryFn: fetchRooms });
  const specialtiesQuery = useQuery({
    queryKey: ["admin-specialties"],
    queryFn: fetchAdminSpecialties,
  });
  const specialties = specialtiesQuery.data ?? [];

  return (
    <div className="admin-columns">
      <RoomCreatePanel specialties={specialties} />
      <RoomsPanel
        rooms={roomsQuery.data ?? []}
        specialties={specialties}
        isLoading={roomsQuery.isPending}
      />
    </div>
  );
}

interface RoomFields {
  code: string;
  name: string;
  floor: string;
  specialtyId: string;
}

function emptyFields(): RoomFields {
  return { code: "", name: "", floor: "", specialtyId: "" };
}

function fieldsOf(room: Room): RoomFields {
  return {
    code: room.code,
    name: room.name ?? "",
    floor: room.floor === null ? "" : String(room.floor),
    specialtyId: room.specialty?.id ?? "",
  };
}

function inputOf(fields: RoomFields): RoomInput {
  const name = fields.name.trim();
  return {
    code: fields.code.trim(),
    name: name === "" ? null : name,
    floor: fields.floor.trim() === "" ? null : Number(fields.floor),
    specialty_id: fields.specialtyId || null,
  };
}

/** The inputs of a room, shared by adding and editing one. */
function RoomFieldset({
  fields,
  specialties,
  onChange,
}: {
  fields: RoomFields;
  specialties: Specialty[];
  onChange: (fields: RoomFields) => void;
}): ReactNode {
  return (
    <>
      <div className="field-row">
        <label className="field">
          <span>Mã phòng</span>
          <input
            name="room_code"
            required
            maxLength={40}
            placeholder="P.101"
            value={fields.code}
            onChange={(event) => {
              onChange({ ...fields, code: event.target.value });
            }}
          />
        </label>
        <label className="field">
          <span>Tầng (không bắt buộc)</span>
          <input
            type="number"
            name="room_floor"
            min={-5}
            max={200}
            value={fields.floor}
            onChange={(event) => {
              onChange({ ...fields, floor: event.target.value });
            }}
          />
        </label>
      </div>
      <label className="field">
        <span>Tên phòng (không bắt buộc)</span>
        <input
          name="room_name"
          maxLength={100}
          placeholder="Phòng khám Nội 1"
          value={fields.name}
          onChange={(event) => {
            onChange({ ...fields, name: event.target.value });
          }}
        />
      </label>
      <label className="field">
        <span>Chuyên khoa (không bắt buộc)</span>
        <select
          name="room_specialty"
          value={fields.specialtyId}
          onChange={(event) => {
            onChange({ ...fields, specialtyId: event.target.value });
          }}
        >
          <option value="">— Dùng chung —</option>
          {specialties
            .filter((specialty) => specialty.is_active || specialty.id === fields.specialtyId)
            .map((specialty) => (
              <option key={specialty.id} value={specialty.id}>
                {specialty.name}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}

function RoomCreatePanel({ specialties }: { specialties: Specialty[] }): ReactNode {
  const queryClient = useQueryClient();
  const [fields, setFields] = useState<RoomFields>(emptyFields);
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (input: RoomInput) => createRoom(input),
    onSuccess: (room) => {
      setNotice(`Đã thêm phòng ${room.code}.`);
      setFields(emptyFields());
      void queryClient.invalidateQueries({ queryKey: ["admin-rooms"] });
    },
    onError: () => {
      setNotice(null);
    },
  });

  return (
    <section className="panel" aria-labelledby="room-create-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <MedicalCrossIcon />
          </span>
          <div>
            <h2 id="room-create-heading">Thêm phòng</h2>
            <p className="panel__subtitle">Phòng mới chọn được ngay khi thêm hoặc sửa bác sĩ</p>
          </div>
        </div>
      </div>
      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(inputOf(fields));
        }}
      >
        <RoomFieldset fields={fields} specialties={specialties} onChange={setFields} />
        {mutation.isError ? <ErrorBanner {...describeError(mutation.error)} /> : null}
        {notice ? <StatusBanner message={notice} /> : null}
        <button type="submit" className="button button--primary" disabled={mutation.isPending}>
          {mutation.isPending ? "Đang thêm…" : "Thêm phòng"}
        </button>
      </form>
    </section>
  );
}

function RoomsPanel({
  rooms,
  specialties,
  isLoading,
}: {
  rooms: Room[];
  specialties: Specialty[];
  isLoading: boolean;
}): ReactNode {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Room | null>(null);
  const [deleting, setDeleting] = useState<Room | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-rooms"] });
    // A new code reaches the doctors in the room.
    void queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
  };
  const toggle = useMutation({
    mutationFn: (room: Room) => updateRoom(room.id, { is_active: !room.is_active }),
    onSuccess: (room) => {
      setNotice(room.is_active ? `Đã mở lại phòng ${room.code}.` : `Đã đóng phòng ${room.code}.`);
      refresh();
    },
  });
  const removal = useMutation({
    mutationFn: (room: Room) => deleteRoom(room.id),
    onSuccess: (_, room) => {
      setDeleting(null);
      setNotice(`Đã xoá phòng ${room.code}.`);
      refresh();
    },
  });
  const failure = toggle.isError ? toggle.error : removal.isError ? removal.error : null;

  return (
    <section className="panel" aria-labelledby="rooms-heading">
      <div className="panel__header">
        <div className="panel__title">
          <span className="panel__icon" aria-hidden="true">
            <ClipboardListIcon />
          </span>
          <div>
            <h2 id="rooms-heading">Danh sách phòng</h2>
            <p className="panel__subtitle">
              {rooms.length} phòng · {rooms.filter((room) => room.is_active).length} đang dùng
            </p>
          </div>
        </div>
      </div>

      {notice ? <StatusBanner message={notice} /> : null}
      {failure ? <ErrorBanner {...describeError(failure)} /> : null}

      {isLoading ? (
        <p className="loading" role="status">
          Đang tải phòng…
        </p>
      ) : rooms.length === 0 ? (
        <p className="panel__subtitle">Chưa có phòng nào.</p>
      ) : (
        <ul className="doctor-roster">
          {rooms.map((room) => (
            <li key={room.id} className={room.is_active ? undefined : "is-inactive"}>
              <div>
                <strong>{roomLabel(room)}</strong>
                <span className="doctor-roster__meta">
                  {room.specialty ? room.specialty.name : "Dùng chung"} ·{" "}
                  {room.doctors > 0 ? `${room.doctors} bác sĩ` : "Chưa có bác sĩ"}
                  {room.is_active ? "" : " · Đã đóng"}
                </span>
              </div>
              <div className="doctor-roster__actions">
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  aria-label={`Sửa phòng ${room.code}`}
                  onClick={() => {
                    setNotice(null);
                    setEditing(room);
                  }}
                >
                  Sửa
                </button>
                <button
                  type="button"
                  className="button button--ghost button--sm"
                  aria-label={`${room.is_active ? "Đóng" : "Mở lại"} phòng ${room.code}`}
                  disabled={toggle.isPending}
                  onClick={() => {
                    setNotice(null);
                    removal.reset();
                    toggle.mutate(room);
                  }}
                >
                  {room.is_active ? "Đóng" : "Mở lại"}
                </button>
                {room.doctors === 0 ? (
                  <button
                    type="button"
                    className="button button--danger-ghost button--sm"
                    aria-label={`Xoá phòng ${room.code}`}
                    onClick={() => {
                      setNotice(null);
                      toggle.reset();
                      removal.reset();
                      setDeleting(room);
                    }}
                  >
                    Xoá
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <RoomEditDialog
          key={editing.id}
          room={editing}
          specialties={specialties}
          onDone={(room) => {
            setEditing(null);
            setNotice(`Đã cập nhật phòng ${room.code}.`);
            refresh();
          }}
          onCancel={() => {
            setEditing(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? `Xoá phòng ${deleting.code}?` : ""}
        description="Phòng chưa có bác sĩ nào nên xoá được. Không hoàn tác được."
        confirmLabel="Xoá phòng"
        pendingLabel="Đang xoá…"
        isPending={removal.isPending}
        onConfirm={() => {
          if (deleting) {
            removal.mutate(deleting);
          }
        }}
        onCancel={() => {
          if (!removal.isPending) {
            setDeleting(null);
          }
        }}
      />
    </section>
  );
}

/** Only the fields that changed. */
function roomChanges(room: Room, next: RoomInput): RoomUpdate {
  const changes: RoomUpdate = {};
  if (next.code !== room.code) changes.code = next.code;
  if (next.name !== room.name) changes.name = next.name;
  if (next.floor !== room.floor) changes.floor = next.floor;
  if (next.specialty_id !== (room.specialty?.id ?? null)) changes.specialty_id = next.specialty_id;
  return changes;
}

function RoomEditDialog({
  room,
  specialties,
  onDone,
  onCancel,
}: {
  room: Room;
  specialties: Specialty[];
  onDone: (room: Room) => void;
  onCancel: () => void;
}): ReactNode {
  const [fields, setFields] = useState<RoomFields>(() => fieldsOf(room));
  const mutation = useMutation({
    mutationFn: (changes: RoomUpdate) => updateRoom(room.id, changes),
    onSuccess: onDone,
  });

  return (
    <FormDialog
      open
      title={`Sửa phòng ${room.code}`}
      submitLabel="Lưu"
      pendingLabel="Đang lưu…"
      isPending={mutation.isPending}
      error={mutation.error ? describeError(mutation.error) : null}
      onCancel={onCancel}
      onSubmit={() => {
        const changes = roomChanges(room, inputOf(fields));
        if (Object.keys(changes).length === 0) {
          onCancel();
          return;
        }
        mutation.mutate(changes);
      }}
    >
      <RoomFieldset fields={fields} specialties={specialties} onChange={setFields} />
      {room.doctors > 0 ? (
        <p className="form-note">Đổi mã phòng thì các bác sĩ trong phòng cũng đổi theo.</p>
      ) : null}
    </FormDialog>
  );
}
