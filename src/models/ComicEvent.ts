export type ComicEventIssueKind = 'main_event' | 'tie_in';
export interface ComicEventIssue {
  id: string;
  eventId: string;
  order: number;
  seriesTitle: string;
  issueNumber: string;
  issueTitle?: string;
  publisher?: string;
  year?: number;
  kind: ComicEventIssueKind;
  linkedEntryId?: string;
  createdAt: string;
  updatedAt: string;
}
export interface ComicEvent {
  id: string;
  title: string;
  publisher?: string;
  year?: number;
  description?: string;
  createdAt: string;
  updatedAt: string;
}
