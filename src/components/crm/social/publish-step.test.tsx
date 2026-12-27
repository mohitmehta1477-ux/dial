import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SocialPublishJob, SocialPublishing, SocialTask } from "@/lib/crm/social";
import { PostComposer } from "./PostComposer";
import { TaskGrid } from "./TaskGrid";
import { approvedContent, statusText } from "./shared";
import { platformState } from "./post-formats";

const task = (status: string): SocialTask => ({ id: status, title: `Reel ${status}`, category: "social_media", priority: "high", instructions: "", assignee_id: "e", manager_id: "m", assignee: "Editor", status, target: 1, delivered: 1, quality: null, start_at: "2026-12-01T00:00:00.000Z", deadline: "2026-12-20T00:00:00.000Z", created_at: "2026-12-01T00:00:00.000Z", started_at: null, submitted_at: null, approved_at: null, completed_at: null, published_at: null, group_id: null, needs_shoot: false, videographer_id: null, videographer: null, shoot_status: null, shoot_location: null, footage_url: null, blocked_by: null, blocked_title: null, blocked_status: null, subtasks_total: 0, subtasks_done: 0, tracked_seconds: 0, running: false, deadline_requests: 0 });

const job: SocialPublishJob = { platform: "youtube", status: "pending", runAt: null, attempts: 0, failure: null, url: null, finishedAt: null, caption: "", title: "", fileId: null, fileName: null, format: "video", visibility: null, stage: null, externalId: null, extraFiles: [], thumbnailName: null, tags: [] };

const publishing = (over: Partial<SocialPublishing> = {}): SocialPublishing => ({
  enabled: true, canManage: true, log: [], platforms: ["youtube", "facebook"], media: {}, carousel: {}, thumbnails: {}, formats: { youtube: ["video"], facebook: ["text", "image"], instagram: ["image"] }, jobs: [],
  accounts: [{ platform: "youtube", connected: true, name: "Studio", needsReconnect: false }, { platform: "facebook", connected: true, name: null, needsReconnect: false }, { platform: "instagram", connected: false, name: null, needsReconnect: false }],
  ...over,
});
const form = (data: SocialPublishing) => render(<QueryClientProvider client={new QueryClient()}><PostComposer taskId="t" files={[]} data={data} onQueued={async () => {}} /></QueryClientProvider>);

describe("Publishing step after approval", () => {
  it("names approved work as ready to publish and leaves other stages as they are", () => {
    expect(statusText("approved")).toBe("Approved · ready to publish");
    expect(statusText("under_review")).toBe("Under review");
  });

  it("puts a Publish button only on approved work, and only for someone who may publish", () => {
    const onOpen = vi.fn(), onPublish = vi.fn();
    const { rerender } = render(<TaskGrid tasks={[task("approved"), task("under_review")]} onOpen={onOpen} onPublish={onPublish} empty="" />);
    expect(screen.getAllByText("Publish")).toHaveLength(1);
    screen.getByRole("button", { name: /Reel approved/ }).click();
    screen.getByRole("button", { name: /Reel under_review/ }).click();
    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    rerender(<TaskGrid tasks={[task("approved")]} onOpen={onOpen} empty="" />);
    expect(screen.queryByText("Publish")).toBeNull();
  });

  it("holds back only the platform that is not connected", () => {
    const data = publishing();
    expect(platformState(data, "youtube")).toEqual({ status: "Connected · Studio", blocked: null });
    expect(platformState(data, "facebook").blocked).toBeNull();
    expect(platformState(data, "instagram")).toMatchObject({ status: "Not connected" });
    expect(platformState(data, "instagram").blocked).toContain("not connected");
  });

  it("holds every platform back while automatic publishing is off, and a platform that already has a post", () => {
    expect(platformState(publishing({ enabled: false }), "youtube").blocked).toContain("switched off");
    const busy = publishing({ jobs: [{ ...job, platform: "youtube", status: "published" }, { ...job, platform: "facebook", status: "failed" }] });
    expect(platformState(busy, "youtube").blocked).toContain("already has a post");
    expect(platformState(busy, "facebook").blocked).toBeNull();
  });

  it("always shows the form with all three platforms, Publish now and Schedule publishing, also when nothing is connected", () => {
    form(publishing({ enabled: false, platforms: [], accounts: [] }));
    for (const name of ["YouTube", "Facebook", "Instagram"]) expect(screen.getByRole("checkbox", { name: new RegExp(name) })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Publish now" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Schedule publishing" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish now" })).toBeDisabled();
  });

  it("gives each ticked platform its own text, hashtags and time, and sends only the connected one", () => {
    form(publishing());
    fireEvent.click(screen.getByRole("checkbox", { name: /Facebook/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Instagram/ }));
    const facebook = within(screen.getByRole("group", { name: "Facebook post" }));
    const instagram = within(screen.getByRole("group", { name: "Instagram post" }));
    fireEvent.change(facebook.getByLabelText(/Caption/), { target: { value: "Only for Facebook" } });
    expect(instagram.getByLabelText(/Caption/)).toHaveValue("");
    expect(facebook.getByLabelText(/Hashtags/)).toBeInTheDocument();
    fireEvent.click(instagram.getByRole("radio", { name: "Schedule publishing" }));
    expect(facebook.getByRole("radio", { name: "Publish now" })).toBeChecked();
    expect(instagram.getByRole("status")).toHaveTextContent("not connected");
    expect(screen.getByRole("button", { name: "Publish now" })).toBeEnabled();
  });

  it("keeps work forwarded to the Head, or still under review, out of Approved content", () => {
    expect(approvedContent(["submitted", "under_review", "head_review", "revision_required", "approved", "scheduled"].map(task)).map((t) => t.status)).toEqual(["approved"]);
  });
});

it("suggests editable titles, descriptions and tags without auto-publishing",async()=>{
 const idea={title:"A compact kitchen",caption:"Smart storage",tags:"Kitchen,Home",style:"English"};
 const request=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(JSON.stringify({source:"CRM",ideas:{youtube:[idea]}})));
 try{
  form(publishing());
  fireEvent.click(screen.getByRole("checkbox",{name:/YouTube/}));
  fireEvent.click(await screen.findByRole("button",{name:"Use & edit"}));
  expect(screen.getByLabelText("Video title")).toHaveValue(idea.title);
  expect(screen.getByLabelText("Description")).toHaveValue("Smart storage\n\n#Kitchen #Home");
  fireEvent.change(screen.getByLabelText("Description"),{target:{value:"My own words"}});
  expect(screen.getByLabelText("Description")).toHaveValue("My own words");
  expect(request).toHaveBeenCalledTimes(1);
 }finally{request.mockRestore();}
});

it("keeps manual Instagram music out of the automatic queue",()=>{
 const data=publishing({accounts:[],platforms:["instagram"],media:{instagram:["image/jpeg"]}});
 render(<QueryClientProvider client={new QueryClient()}><PostComposer taskId="t" files={[{id:"a",name:"home.jpg",mime:"image/jpeg"}]} data={data} onQueued={async()=>{}} /></QueryClientProvider>);
 fireEvent.click(screen.getByRole("checkbox",{name:/Instagram/}));
 const toggle=screen.getByLabelText("Add audio in Instagram");
 fireEvent.click(toggle);
 expect(screen.getByText("Save home.jpg")).toHaveAttribute("href","/api/hostinger/social-media/a?download");
 expect(screen.queryByRole("button",{name:"Publish now"})).toBeNull();
 fireEvent.click(toggle);
 expect(screen.getByRole("button",{name:"Publish now"})).toBeEnabled();
});

it("stages Facebook alone when Instagram will be finished in the app",()=>{
 const stage=vi.fn();
 const data=publishing({accounts:[],platforms:["instagram","facebook"],media:{instagram:["image/jpeg"],facebook:["image/jpeg"]},formats:{facebook:["image"],instagram:["image"]}});
 render(<QueryClientProvider client={new QueryClient()}><PostComposer stage={stage} taskId="t" files={[{id:"a",name:"home.jpg",mime:"image/jpeg"}]} data={data} onQueued={async()=>{}} /></QueryClientProvider>);
 fireEvent.change(screen.getByLabelText(/date and time to publish/),{target:{value:"2030-01-01T14:30"}});
 fireEvent.click(screen.getByRole("checkbox",{name:/Instagram/}));
 fireEvent.click(screen.getByLabelText("Add audio in Instagram"));
 fireEvent.click(screen.getByRole("checkbox",{name:/Facebook/}));
 fireEvent.click(screen.getByRole("button",{name:"Add scheduled posts to batch"}));
 return vi.waitFor(()=>{
 expect(stage).toHaveBeenCalledTimes(1);
 expect(stage).toHaveBeenCalledWith(expect.objectContaining({platform:"facebook"}));
 });
});

it.each(["instagram","youtube"])("stages a complete %s post with pasted hashtags and a UTC schedule",async platform=>{
 const stage=vi.fn(), yt=platform==="youtube";
 const data=publishing({accounts:[],platforms:[platform],media:{[platform]:["video/mp4"]},formats:{[platform]:[yt?"video":"reel"]}});
 const cache=new QueryClient();
 cache.setQueryData(["me"],{id:"editor"});
 render(<QueryClientProvider client={cache}><PostComposer stage={stage} taskId="t" files={[{id:"clip",name:"tour.mp4",mime:"video/mp4"}]} data={data} onQueued={async()=>{}} /></QueryClientProvider>);
 fireEvent.click(screen.getByRole("checkbox",{name:yt?/YouTube/:/Instagram/}));
 const future="2031-06-10T14:30";
 fireEvent.change(screen.getByLabelText(/date and time to publish/),{target:{value:future}});
 fireEvent.change(screen.getByLabelText(yt?/Description/:/Caption \/ text/),{target:{value:"Tour"}});
 if(yt)fireEvent.change(screen.getByLabelText("Video title"),{target:{value:"Villa tour"}});
 else {fireEvent.change(screen.getByLabelText("Invite collaborators"),{target:{value:"@Studio,studio"}});fireEvent.change(screen.getByLabelText(/Share Reel to Feed/),{target:{value:"no"}});fireEvent.change(screen.getByLabelText("Cover time in seconds"),{target:{value:"1.25"}});}
 fireEvent.change(screen.getByPlaceholderText("interiordesign, modular kitchen"),{target:{value:"#Kitchen #interiors #Kitchen #डिज़ाइन #Delhi #Mumbai #HomeDecor #Design, modular kitchen"}});
 fireEvent.click(screen.getByText("Save draft"));
 fireEvent.click(screen.getByRole("button",{name:"Add scheduled posts to batch"}));
 await vi.waitFor(()=>expect(stage).toHaveBeenCalledOnce());
 expect(stage).toHaveBeenCalledWith(expect.objectContaining({
   ...(yt?{}:{meta:{collaborators:["studio"],shareToFeed:false,offsetMs:1250}}),
   platform,fileId:"clip",runAt:new Date(future).toISOString(),tags:["Kitchen","interiors","डिज़ाइन","Delhi","Mumbai","HomeDecor","Design","modular kitchen"],
   caption:yt?"Tour\n\n#Kitchen #interiors #डिज़ाइन #Delhi #Mumbai #HomeDecor #Design #modularkitchen":"Tour",
   ...(yt?{title:"Villa tour",visibility:"public",youtube:expect.objectContaining({kids:false})}:{})
 }));
});

it("keeps descriptions with the correct photo after reordering and rejects excess invites",async()=>{
 const stage=vi.fn();
 const data=publishing({accounts:[],platforms:["instagram"],media:{instagram:["image/jpeg"]},carousel:{instagram:["image/jpeg"]},formats:{instagram:["carousel"]}});
 render(<QueryClientProvider client={new QueryClient()}><PostComposer stage={stage} taskId="t" files={["a","b"].map(id=>({id,name:id+".jpg",mime:"image/jpeg"}))} data={data} onQueued={async()=>{}} /></QueryClientProvider>);
 fireEvent.change(screen.getByLabelText(/date and time to publish/),{target:{value:"2031-01-01T14:30"}});
 fireEvent.click(screen.getByRole("checkbox",{name:/Instagram/}));
 fireEvent.click(screen.getByRole("checkbox",{name:"a.jpg"}));
 fireEvent.change(screen.getByLabelText("Alt text for photo 1"),{target:{value:"Kitchen"}});
 fireEvent.change(screen.getByLabelText("Alt text for photo 2"),{target:{value:"Stairs"}});
 fireEvent.click(screen.getByLabelText("Move item 2 up"));
 expect(screen.getByLabelText("Alt text for photo 1")).toHaveValue("Stairs");
 fireEvent.change(screen.getByLabelText("Invite collaborators"),{target:{value:"a,b,c,d"}});
 expect(screen.getByText(/Enter up to 3 Instagram/)).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Invite collaborators"),{target:{value:"@studio"}});
 fireEvent.click(screen.getByRole("button",{name:"Add scheduled posts to batch"}));
 await vi.waitFor(()=>expect(stage).toHaveBeenCalledWith(expect.objectContaining({fileId:"a",extraFileIds:["b"],meta:{alt:["Stairs","Kitchen"],collaborators:["studio"]}})));
});

it('stages story mentions with positions but no caption or feed fields',async()=>{
 const stage=vi.fn()
 const data=publishing({accounts:[],platforms:['instagram'],media:{instagram:['image/jpeg']},formats:{instagram:['story']}})
 render(<QueryClientProvider client={new QueryClient()}><PostComposer stage={stage} taskId="t" files={[{id:'a',name:'img.jpg',mime:'image/jpeg'}]} data={data} onQueued={async()=>{}} /></QueryClientProvider>)
 fireEvent.change(screen.getByLabelText(/date and time to publish/),{target:{value:"2031-01-01T14:30"}})
 fireEvent.click(screen.getByRole('checkbox',{name:/Instagram/}))
 fireEvent.change(screen.getByLabelText(/Mention public accounts/),{target:{value:'@home:20:80'}})
 fireEvent.click(screen.getByRole('button',{name:'Add scheduled posts to batch'}))
 await vi.waitFor(()=>expect(stage).toHaveBeenCalledWith(expect.objectContaining({caption:'',meta:{people:[{username:'home',x:.2,y:.8}]}})))
})
