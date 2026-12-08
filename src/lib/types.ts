/** 0/1 flags are used instead of booleans so Dexie can index them. */
export type Flag = 0 | 1;

interface SyncFields {
  id: string;
  createdAt: number;
  /** Last change time (ms). Used for "latest change wins" when syncing. */
  updatedAt: number;
  /** Soft delete, so deletions can sync to the cloud too. */
  deleted: Flag;
  /** 0 = waiting to be uploaded, 1 = saved in the cloud. */
  synced: Flag;
}

export interface Customer extends SyncFields {
  name: string;
  phone: string;
  /** Last time something happened for this customer — used to sort the list. */
  lastActiveAt: number;
}

export interface Session extends SyncFields {
  customerId: string;
  startAt: number;
  endAt: number | null;
  /** 1 while the tube-well is running for this session. */
  running: Flag;
  /** Price per hour that was in effect when this session started. */
  rate: number;
  /** Whole minutes billed (filled in on stop). */
  minutes: number;
  /** Amount in whole currency units (filled in on stop). */
  amount: number;
  note: string;
  /** 1 if an admin changed this record by hand. */
  edited: Flag;
}

export interface Payment extends SyncFields {
  customerId: string;
  amount: number;
  /** Date the money was received (ms). */
  date: number;
  note: string;
  edited: Flag;
}

export interface Rate extends SyncFields {
  /** Price per hour. */
  rate: number;
  /** This price applies from this moment until the next rate starts. */
  fromAt: number;
}

export type TableName = 'customers' | 'sessions' | 'payments' | 'rates';
