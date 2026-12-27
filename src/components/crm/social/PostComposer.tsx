import {MetaExtras} from "./MetaExtras";
import {MetaFields} from "./MetaFields";
import {metaOptions} from "./meta-options";
import { socialFileUrl } from "./shared";
import {ComposerTools} from "./Growth";
import {CopyIdeas} from "./CopyIdeas";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { socialPublishingApi, type SocialPublishing, type SocialQueueInput } from "@/lib/crm/social";
import { ALL_PLATFORMS, EMPTY_DRAFT, platformState, postChoices, publicCaption, postProblem, tagList, type PostDraft, type PostFile } from "./post-formats";
import { formatName, mediaList, platformName } from "./publish-text";

const field = "grid gap-1 text-sm font-medium";
const select = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const VISIBILITY = [["public", "Public"], ["unlisted", "Unlisted"], ["private", "Private"]] as const;

/** Publish now or Schedule publishing, with the date and time when scheduled. `name` keeps each group of radios apart. */
function WhenFields({ name, legend, later, runAt, onChange }: { name: string; legend: string; later: boolean; runAt: string; onChange: (next: { later?: boolean; runAt?: string }) => void }) {
  return (
    <fieldset className="grid gap-2 text-sm">
      <legend className="font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <label className="flex items-center gap-2 font-normal"><input type="radio" name={name} checked={!later} onChange={() => onChange({ later: false })} />Publish now</label>
        <label className="flex items-center gap-2 font-normal"><input type="radio" name={name} checked={later} onChange={() => onChange({ later: true })} />Schedule publishing</label>
      </div>
      {later ? <Input type="datetime-local" aria-label={`${legend}: date and time to publish`} value={runAt} onChange={(e) => onChange({ runAt: e.target.value })} /> : <span className="text-xs text-muted-foreground">Goes out within a minute.</span>}
      {later && <span className="text-xs text-muted-foreground">Device time ({Intl.DateTimeFormat().resolvedOptions().timeZone}). The CRM publishes even when signed out.</span>}
    </fieldset>
  );
}

/** One platform's own post: format, files, title, text, hashtags, settings and its own time. */
function PlatformFields({ taskId,data, files, platform, draft, blocked, onChange }: {taskId:string; data: SocialPublishing; files: PostFile[]; platform: string; draft: PostDraft; blocked: string | null; onChange: (next: Partial<PostDraft>) => void }) {
  const c = postChoices(data, files, platform, draft);
  const youtube = platform === "youtube";
  return (
    <fieldset className="grid gap-3 rounded-lg border p-3" aria-label={`${platformName(platform)} post`}>
      <legend className="px-1 text-sm font-semibold">{platformName(platform)}</legend>
      {!!data.channels?.some(r=>r.platform===platform)&&<label className={field}>Publish to<select className={select} value={draft.account??data.channels.find(r=>r.platform===platform)?.id} onChange={e=>onChange({account:e.target.value,playlist:""})}>{data.channels.filter(r=>r.platform===platform).map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label>}
      {blocked && !draft.manualAudio && <p role="status" className="rounded-md border border-dashed p-2 text-xs">{blocked} You can prepare the post here; publishing to {platformName(platform)} opens once this is sorted.</p>}
      <label className={field}>
        Content format
        <select className={select} value={c.format} onChange={(e) => onChange({ format: e.target.value, fileId:"", extraIds:[], thumbId:"" })}>
          {c.formats.map((name) => <option key={name} value={name}>{formatName(name)}</option>)}
        </select>
        {c.format === "short" && <span className="text-xs font-normal text-muted-foreground">Vertical or square, up to 3 minutes. YouTube itself decides whether it is shown as a Short.</span>}
        {c.format === "text" && <span className="text-xs font-normal text-muted-foreground">Only the text below is posted, without a file.</span>}
      </label>
      {youtube && <details><summary>Category, audience and playlist</summary><div className="grid gap-2 py-2">
      <label className={field}>Category<select className={select} value={draft.category??""} onChange={e=>onChange({category:e.target.value})}><option value="">Channel default</option><option value="26">How-to &amp; Style</option><option value="27">Education</option><option value="22">People &amp; Blogs</option><option value="24">Entertainment</option><option value="28">Science &amp; Technology</option></select></label>
      
      <label><input type="checkbox" checked={draft.kids??false} onChange={e=>onChange({kids:e.target.checked})}/> Made for kids</label></div></details>}
      {c.format==="story" && <p>Stories use only the media. Your caption and tags are kept for other formats.</p>}
      {c.format !== "text" && (
        <label className={field}>
          {c.many ? "First file" : "File to post"}
          <select className={select} value={c.fileId} disabled={c.mainChoices.length === 0} onChange={(e) => onChange({ fileId: e.target.value })}>
            {c.mainChoices.length === 0 && <option value="">No usable file</option>}
            {c.mainChoices.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
          </select>
          <span className="text-xs font-normal text-muted-foreground">{formatName(c.format)} on {platformName(platform)} takes {mediaList(c.mainTypes)} files.</span>
        </label>
      )}
      {c.many && c.fileId && (
        <fieldset className="grid gap-1 text-sm">
          <legend className="font-medium">More files in the same post</legend>
          {c.extraChoices.length === 0 && <span className="text-xs text-muted-foreground">This task has no second file of a usable type.</span>}
          {c.extraChoices.map((file) => (
            <label key={file.id} className="flex items-center gap-2 font-normal">
              <input type="checkbox" checked={c.extraIds.includes(file.id)} disabled={!c.extraIds.includes(file.id) && c.extraIds.length >= 9} onChange={(e) => onChange({ extraIds: e.target.checked ? [...c.extraIds, file.id] : c.extraIds.filter((id) => id !== file.id) })} />
              <span className="min-w-0 truncate">{file.name}</span>
            </label>
          ))}
          <span className="text-xs text-muted-foreground">Two to ten files in one post, in the order you tick them.</span>
        </fieldset>
      )}
      {c.thumbChoices.length > 0 && (
        <label className={field}>
          {platform === "instagram" ? "Cover image" : "Thumbnail"}
          <select className={select} value={c.thumbId} onChange={(e) => onChange({ thumbId: e.target.value })}>
            <option value="">None</option>
            {c.thumbChoices.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
          </select>
          {youtube && <span className="text-xs font-normal text-muted-foreground">YouTube accepts a custom thumbnail only on a verified channel.</span>}
        </label>
      )}
      {youtube && (
        <>
          <label className={field}>
            Video title
            <Input value={draft.title} maxLength={100} placeholder="Leave empty to use the task title" onChange={(e) => onChange({ title: e.target.value })} />
          </label>
          <label className={field}>
            Who can see it
            <select className={select} value={draft.visibility} onChange={(e) => onChange({ visibility: e.target.value })}>
              {VISIBILITY.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        </>
      )}
      {c.format!=="story"&&<><CopyIdeas id={taskId} platform={platform} draft={draft} change={onChange}/><ComposerTools draft={draft} change={onChange} account={youtube?(draft.account??data.channels?.find(r=>r.platform===platform)?.id??""):""}/></>}
      <label className={field}>
        {youtube ? "Description" : "Caption / text"}
        <Textarea value={draft.caption} maxLength={2200} onChange={(e) => onChange({ caption: e.target.value })} />
        {c.format === "text" && !draft.caption.trim() && <span className="text-xs font-normal text-destructive">A text post needs its text.</span>}
      </label>
      <label className={field}>
        {youtube ? "Tags" : "Hashtags"}
        <Input value={draft.tags} placeholder="interiordesign, modular kitchen" onChange={(e) => onChange({ tags: e.target.value })} />
        <span className="text-xs font-normal text-muted-foreground">Paste #hashtags or separate keywords with commas. {youtube ? "YouTube gets keywords and visible hashtags in the description." : `${platformName(platform)} gets them as hashtags after the caption.`}</span>
      </label>

      <MetaExtras platform={platform} draft={draft} format={c.format} change={onChange}/>
      <MetaFields {...{platform,draft,c,files,onChange}}/>
      {platform === "instagram" && (
        <div className="grid gap-2 rounded-xl border bg-secondary/30 p-3 text-sm">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={!!draft.manualAudio} onChange={e=>onChange({manualAudio:e.target.checked})} />
            Add audio in Instagram
          </label>
          {draft.manualAudio ? <>
            <p role="status">Finish manually. CRM will skip Instagram for this submission. Existing schedules stay unchanged.</p>
            {data.jobs.some(j=>j.platform==="instagram" && !["failed","cancelled"].includes(j.status)) && <p role="alert">Check the existing Instagram post or schedule before posting again.</p>}
            <p>Save your media to Photos, then open Instagram on your phone. Select the correct account, create a post, choose your media and tap the music icon.</p>
            <div className="flex flex-wrap gap-2">
              {[c.fileId,...c.extraIds,c.thumbId].filter(Boolean).map(id=>
                <Button key={id} asChild size="sm" variant="outline"><a href={socialFileUrl(id,true)} download={files.find(f=>f.id===id)?.name}>Save {id===c.thumbId?"cover":files.find(f=>f.id===id)?.name}</a></Button>)}
              {!c.fileId && <span>Select a photo or video above.</span>}
              {c.format!=="story" && <Button type="button" size="sm" variant="outline" disabled={!draft.caption.trim()&&!tagList(draft.tags).length} onClick={async()=>{
                const text=publicCaption(draft.caption,tagList(draft.tags));
                try {await navigator.clipboard.writeText(text);toast.success("Caption copied");}catch{toast.error("Select and copy the caption manually.");}
              }}>Copy caption &amp; hashtags</Button>}
              <Button asChild size="sm"><a href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer">Open Instagram</a></Button>
            </div>
          </> : <p>For automatic publishing, use the approved video with its audio. Mix music in Upload your work before approval. Choose manual posting to use music available in the Instagram app.</p>}
        </div>
      )}
      {!draft.manualAudio && <WhenFields name={`post-when-${platform}`} legend={`When on ${platformName(platform)}`} later={draft.later} runAt={draft.runAt} onChange={onChange} />}
    </fieldset>
  );
}

/**
 * Always shown on approved work: every platform with its own connection status, its own format, text, hashtags, settings
 * and time. Only a platform that cannot be sent to right now is held back; the others go out on their own.
 */
export function PostComposer({ taskId, files, data, onQueued,stage }: {stage?:(item:SocialQueueInput)=>void; taskId: string; files: PostFile[]; data: SocialPublishing; onQueued: () => Promise<void> }) {
  const cache=useQueryClient();
  const owner=cache.getQueryData<{id:string}>(["me"])?.id;
  const draftKey=["post-draft",owner,taskId,stage?"batch":"single"];
  const [saved,save]=useState(()=>owner?cache.getQueryData<{picked:string[]; drafts:Record<string,PostDraft>}>(draftKey):undefined);
  const [picked, setPicked] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PostDraft>>({});
  // The time chosen before a platform is ticked; each platform starts from it and can then be given its own.
  const [later, setLater] = useState(!!stage);
  const [runAt, setRunAt] = useState("");

  const draftOf = (name: string) => drafts[name] ?? { ...EMPTY_DRAFT, later, runAt };
  const choices = picked.map((name) => {
    const draft = draftOf(name);
    const c = postChoices(data, files, name, draft);
    const blocked = name==="instagram" && draft.manualAudio ? "Finish in Instagram." : platformState(data, name).blocked;
    const {meta,problem:metaError}=metaOptions(name,draft,c); const problem = metaError || (draft.account && !data.channels?.some(channel=>channel.platform===name&&channel.id===draft.account) ? "Select a connected account." : draft.fileId && c.fileId!==draft.fileId ? "Select a file again for this format." : postProblem(name,draft,c));
    return { meta, name, draft, c, blocked, problem, ready: !problem };
  });
  const sendable = choices.filter((choice) => !choice.blocked);
  const ready = sendable.length > 0 && sendable.every((choice) => choice.ready);
  const scheduled = sendable.filter((choice) => choice.draft.later).length;

  const queue = useMutation({
    // One request per platform: a platform that is refused never holds back the others.
    mutationFn: async () => {
      const failed: string[] = [];
      const sent: string[] = [];
      for (const { meta, name, draft, c } of sendable) {
        const input: SocialQueueInput = { id: taskId, platform: name, account:draft.account??data.channels?.find(r=>r.platform===name)?.id, format: c.format, caption: c.format==="story" ? "" : name==="youtube" ? publicCaption(draft.caption,tagList(draft.tags)) : draft.caption.trim() };
        if(Object.keys(meta).length) input.meta=meta;
        if (c.fileId) input.fileId = c.fileId;
        if (c.extraIds.length) input.extraFileIds = c.extraIds;
        if (c.thumbId) input.thumbnailFileId = c.thumbId;
        if (name === "youtube") { input.youtube={category:draft.category||undefined,playlist:draft.playlist?.trim()||undefined,kids:draft.kids??false}; input.visibility = draft.visibility; if (draft.title.trim()) input.title = draft.title.trim(); }
        const tags = c.format==="story" ? [] : tagList(draft.tags);
        if (tags.length) input.tags = tags;
        if (draft.later && draft.runAt) input.runAt = new Date(draft.runAt).toISOString();
        if(stage){stage(input);sent.push(name);continue;}
        try { await socialPublishingApi.queue(input); sent.push(name); }
        catch (error) { failed.push(`${platformName(name)}: ${error instanceof Error ? error.message : "refused"}`); }
      }
      return { sent, failed };
    },
    onSuccess: async ({ sent, failed }) => {
      if(sent.length && saved){
        const kept=saved.picked.filter(n=>!sent.includes(n));
        const rest=kept.length?{picked:kept,drafts:Object.fromEntries(Object.entries(saved.drafts).filter(([key])=>kept.includes(key)))}:undefined;
        save(rest);
        if(rest)cache.setQueryData(draftKey,rest);
        else cache.removeQueries({queryKey:draftKey,exact:true});
      }
      await onQueued();
      for (const message of failed) toast.error(message);
      if (sent.length) {
        toast.success(stage?"Prepared. Schedule the batch below.":sent.map((name) => `${platformName(name)}: ${draftOf(name).later ? "scheduled" : "publishing now"}`).join(" · "));
        // A platform that went out leaves the form; one that was refused keeps what was typed.
        setPicked((list) => list.filter((name) => !sent.includes(name)));
        setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([name]) => !sent.includes(name))));
      }
    },
    onError: (error) => toast.error(error.message),
  });

  const action = scheduled === 0 ? "Publish now" : scheduled === sendable.length ? "Schedule publishing" : "Publish and schedule";
  return (
    <form className="grid min-w-0 gap-3 rounded-lg border p-3 [&_fieldset]:min-w-0 [&_select]:max-w-full [&_input]:min-w-0" aria-label="New post" onSubmit={(e) => { e.preventDefault(); if(ready && !queue.isPending && (!stage || scheduled===sendable.length)) queue.mutate(); }}>
      <fieldset className="grid gap-2 text-sm">
        <legend className="font-medium">Post to</legend>
        <ul className="grid gap-2" aria-label="Platforms">
          {ALL_PLATFORMS.map((name) => {
            const state = platformState(data, name);
            return (
              <li key={name} className="grid gap-1 rounded-md border p-2">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={picked.includes(name)} onChange={(e) => { setPicked(e.target.checked ? [...picked, name] : picked.filter((item) => item !== name)); if (e.target.checked) setDrafts((all) => ({ ...all, [name]: all[name] ?? { ...EMPTY_DRAFT, later, runAt } })); }} />
                  {platformName(name)}
                  <span className={state.blocked ? "font-normal text-muted-foreground" : "font-normal text-primary"}>· {state.status}</span>
                </label>
                {state.blocked && <span className="text-xs text-muted-foreground">{state.blocked}</span>}
              </li>
            );
          })}
        </ul>
        <span className="text-xs text-muted-foreground">Tick one or several. Each platform has its own text and time, and is sent and tracked on its own.</span>
      </fieldset>
      {owner && <div className="flex flex-wrap items-center gap-2 text-xs">
      {picked.length>0&&<Button type="button" size="sm" variant="outline" disabled={queue.isPending} onClick={()=>{
        const state={picked,drafts};cache.setQueryDefaults(draftKey,{gcTime:Infinity});cache.setQueryData(draftKey,state);save(state);toast.success("Draft saved until reload or sign-out");
      }}>Save draft</Button>}
      {saved&&<><Button type="button" size="sm" variant="outline" disabled={queue.isPending} onClick={()=>{
       if(picked.length && !window.confirm("Replace the current entries with the saved draft?"))return;
       setPicked(saved.picked);setDrafts(saved.drafts);queue.reset();
      }}>Restore draft</Button><Button size="sm" type="button" variant="ghost" onClick={()=>{save(undefined);cache.removeQueries({queryKey:draftKey,exact:true})}}>Discard saved draft</Button></>}
      {(picked.length>0||saved)&&<span>Available until reload or sign-out</span>}</div>}
      {picked.length === 0 && <WhenFields name="post-when" legend="When" later={later} runAt={runAt} onChange={(next) => { if (next.later !== undefined) setLater(next.later); if (next.runAt !== undefined) setRunAt(next.runAt); }} />}
      {choices.map(({ name, draft, blocked }) => (
        <PlatformFields taskId={taskId} key={name} data={data} files={files} platform={name} draft={draft} blocked={blocked} onChange={(next) => { if(queue.isError||queue.data?.failed.length)queue.reset();setDrafts((all) => ({ ...all, [name]: { ...draftOf(name), ...(next.account!==undefined||next.format!==undefined?{trial:"",place:"",peopleTags:"",products:"",collab:"",link:"",audioName:"",feed:""}:{}), ...(next.fileId!==undefined?{coverSec:""}:{}), ...next } }))}} />
      ))}
      {sendable.length>0 && <section className="grid min-w-0 gap-3 rounded-xl border bg-secondary/25 p-3 text-sm" aria-label="Review before publishing">
      <h3 className="font-semibold">Review before publishing</h3>
      {sendable.map(({name,draft,c,meta})=>{
       const channel=data.channels?.find(ch=>ch.platform===name&&(!draft.account||ch.id===draft.account));
       const normalize=(s:string)=>s.trim().replace(/\s+/g," ").toLowerCase();
       const duplicate=c.format!=="story"&&draft.caption.trim()&&data.recent?.find(r=>r.platform===name&&normalize(r.caption)===normalize(draft.caption));
       const media=files.find(f=>f.id===c.fileId);
       const text=c.format==="story"?"":publicCaption(draft.caption,tagList(draft.tags));
       return <div key={name} className="grid min-w-0 gap-1 border-t pt-2 [overflow-wrap:anywhere]">
       <strong>{platformName(name)} · {channel?.name || data.accounts.find(a=>a.platform===name)?.name || "Default account"} · {formatName(c.format)}</strong>
       <p>{draft.later ? draft.runAt ? new Date(draft.runAt).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST" : "Choose a date" : "Publish now"} · {files.find(f=>f.id===c.fileId)?.name ?? "Text only"}</p>
       {duplicate&&<p role="status" className="font-medium text-amber-800">Same caption found on {duplicate.title}. Review before publishing again.</p>}
       {meta.trial&&<p>Trial Reel · {meta.trial==="MANUAL"?"Manual sharing":"Auto-share based on performance"}</p>}{meta.place&&<p>Location ID {meta.place}</p>}{meta.people&&<p>Tagged {meta.people.map(t=>"@"+t.username).join(", ")}</p>}{meta.products&&<p>Products {meta.products.join(", ")}</p>}
       {meta.collaborators?.length ? <p>Invite {meta.collaborators.map(n=>"@"+n).join(", ")}</p>:null}{meta.link&&<p>{meta.link}</p>}{meta.shareToFeed!==undefined&&<p>{meta.shareToFeed?"Feed and Reels":"Reels only"}</p>}
       {media && <details><summary className="cursor-pointer">Preview media</summary>
        {media.mime==="video/mp4"?<video controls playsInline preload="none" className="max-h-72 w-full" key={media.id} src={socialFileUrl(media.id)}/>:<img loading="lazy" alt={media.name} className="max-h-72 max-w-full object-contain" src={socialFileUrl(media.id)}/>}
        {c.extraIds.map(id=>files.find(f=>f.id===id)?.mime==="video/mp4"?<video key={id} controls playsInline preload="none" className="max-h-72 w-full" src={socialFileUrl(id)}/>:<img key={id} loading="lazy" alt={files.find(f=>f.id===id)?.name??"Carousel item"} className="max-h-60 max-w-full object-contain" src={socialFileUrl(id)}/>)}
       </details>}
       {name==="youtube"&&<p>{draft.title.trim()||"Task title"} · {draft.visibility} · {draft.kids?"Made for kids":"Not made for kids"}</p>}
       {text&&<details><summary className="cursor-pointer">Caption and hashtags · {text.length}/2200</summary><p className="whitespace-pre-wrap">{text}</p></details>}
       {data.jobs.some(j=>j.platform===name&&j.status==="pending")&&<p className="font-semibold">This replaces the pending post on {platformName(name)}.</p>}
       </div>
      })}
      </section>}
      {sendable.map(({name,problem})=>problem && <p className="text-sm text-destructive" role="alert" key={name}>{platformName(name)} · {problem}</p>)}
      {queue.data?.failed.map(message=><p className="text-sm text-destructive" role="alert" key={message}>{message}</p>)}
      {picked.length === 0 && <p className="text-xs text-muted-foreground">Tick a platform above, then publish.</p>}
      {picked.some(name=>!draftOf(name).manualAudio) && sendable.length === 0 && <p role="status" className="text-xs text-muted-foreground">None of the ticked platforms can be published to right now. Their reasons are shown above.</p>}
      {sendable.length > 0 && sendable.length < choices.length && <p role="status" className="text-xs text-muted-foreground">Goes to {sendable.map((choice) => platformName(choice.name)).join(", ")}. {choices.filter((choice) => choice.blocked).map((choice) => platformName(choice.name)).join(", ")} is left out for now.</p>}
      {!(picked.length===1 && picked[0]==="instagram" && draftOf("instagram").manualAudio) && <div>
        <Button type="submit" disabled={queue.isPending || !ready|| (!!stage&&scheduled!==sendable.length)}>{stage?"Add scheduled posts to batch":queue.isPending ? "Queueing…" : picked.length === 0 ? (later ? "Schedule publishing" : "Publish now") : action}</Button>
      </div>}
    </form>
  );
}
