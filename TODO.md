# Lathe web app TODO

## Inbox

Add ideas or bugs here as they come up. Move items to **Next** when you're
ready to work on them.

<!-- - [ ] New idea or bug -->

## Next

- [ ] welcome wizzard not shown on first visit

## UI / UX
## Post
## part / sections / stock
## Containment
- [ ] display distance from snapped edge
## operations
## simulation
## Future
- [ ] review framework- lit, react?
- [ ] tool management with liblathe (shape, not string).
## Done
- [x] post - why have end words and post amble?
- [x] yellow removed material too strong
- [x] Investigate surface speed
- [x] better post icon. Envelope?
- [x] define default state, including default tools, posts, and job settings
- [x] fit button transparent - why not greyed?
- [x] corner chamfer fillet window review 
- [x] default zoom should be reduced
- [x] Gcode preview - search controls?
- [x] chamfer looses its corner reference when sections are changed
- [x] Make datum bigger
- [x] block all default right click actions
- [x] remove message shown at bottom of canvas
- [x] lacks accuracy
- [x] show threaded finish?
- [x] post or simulate with outdated operation shows browser message
- [x] operation dimensional spinboxs should have 0.5 mm step
- [x] Split index - maximise code and component reuse
- [x] Simplify welcome guide
    - project introduction
    - help window 
    - github issues
- [x] help should include remaining stock
- [x] remove threading details and removed material info
- [x] only show containment when containment tab is active?
- [x] snapping for internal
- [x] slope for internal
- [x] double click a section to select the entirepart
- [x] move part within stock - only show dimensions to start and end
- [x] only show slope when moving a handle that affects its value
- [x] only show z dimensions for the selected element (section, part)
- [x] internal part should not show stock. It should show the inside of the part. 
- [x] allow selecting stock
- [x] show stock dimensions when selecting stock
- [x] Add Interface Node
- [x] Review missing functionality
- [x] Mouse controls
- [x] Add Simplified images and animations
- [x] Reduce text
- [x] move welcome guide to toolbar in help window
- [x] Difference between part and section images not clear
- [x] about window
- [x] welcome wizard
    - Job
    - Stock
    - Part
        - sections
        - internal diameters
        - corner treatment?
        - Position part
    - Operations
    - Containment
    - Simulation
    - Tool Library
    - Post Processor
- [x] Move notification somewhere
- [x] chamfer cannot be positioned correctly
- [x] chamfer cannot select grooving tool
- [x] threading operation errors M8 on 8mm diameter - check thread data M8
- [x] remaining stock shows entire stock not the operation before
- [x] Review architecture - simplify, individual testable classes, tools, post, section, operation, simulation, job, stock, origin
- [x] Review, consolidate and improve all icons
- [x] Review design / theme - consistency - extra simple
- [x] grid doesn't fill space
- [x] remove tool tips on stock and part sections
- [x] tick on operation form, greyed out when not applicable
- [x] changing a single operation invalidate all operations
- [x] Too Many buttons - Move panel controls to panels? Burger menu?
- [x] simulation speed looks weird
- [x] add more common post processors, line numbering, make post config more flexible
- [x] Add internal machining and simulation for internal part sections.
- [x] split material data out in to the data folder
- [x] combined tool table and post processor configuration?
- [x] understand when to process part
- [x] Define project name (currently 'Lathe profile prototype') - Revolve current favorite
- [x] feeds and speeds calculator for materials and operations
- [x] Show tool shape in tool library
- [x] improve axis definition
- [x] enable mouse wheel, scroll for zooming, hold for panning, double click to fit
- [x] Why add tools to the job? Why not just select from the tool library when creating an operation?
- [x] Import the tool table from exported JSON
- [x] Show operation name in Gcode as a comment before the operation block
- [x] Add a grid background to the canvas
- [x] tool selection window should show all tools - grey out uncompatible tools
- [x] z dimension handles hidden behind zoom and fit buttons
- [x] z dimension handles are fixed when zooming. is this desireable? - now follow the stock, clamped to stay in view
- [x] Simulate at real feed and speed
- [x] Add forward and back to skip simulation operations
- [x] Add playback speed for simulation
- [x] review fonts for consistency
- [x] Thread operation missing thread options
- [x] checkbox not consistent - allow grooving / postprocessor edit
- [x] Remove the grey inset on the canvas
- [x] Allow all operations to be removed
- [x] fix chamfer and chamfer containment (1 corner per chamfer op, containment sized to op, with chamfer side selection [Like freecad addon])
- [x] centerline grip is hidden - redesign
- [x] Separate operation settings and containment into tabs; keep feed and spindle settings in the tool library.
- [x] Align checkboxes with their labels in operation forms.
- [x] Use common labels for shared operation controls.
- [x] Explain the simple-workflow goal in the README.
- [x] Move panel controls to the right of the header.
- [x] Add drawing zoom controls with constant-size text.
- [x] Add handles for internal diameters.
- [x] Add a bore by dragging the selected section's centreline grip.
- [x] Add a header toggle to hide or restore the simulation timeline.
- [x] Reorder operations by drag-and-drop in the project tree.
exploration- [x] Replace Download G-code with a Post G-code icon and tooltip.
- [x] Make containment available on all operations, with axial limits for drilling.
- [x] Add LibLathe Chamfer, Thread, and Part-off operations.
- [x] Remove the app-only Grooving operation; Roughing and Profiling accept grooving inserts.
- [x] Align existing Roughing, Profiling, and Drilling controls with LibLathe.
- [x] Add grblHAL lathe post processor.
- [x] Add configurable G-code preamble and postamble.
- [x] Add per-section internal diameters to the part model and drawing.
- [x] Allow containment bigger than the part and stock; snap dragged limits to stock and part boundaries.
- [x] Add a header toggle to collapse and restore the Properties panel.
- [x] Add postprocessor selection and configuration to Properties.
- [x] Download generated G-code without playing the simulation.
- [x] Add per-operation coolant selection, defaulting new operations to Job Properties; emit LinuxCNC coolant codes.
- [x] Rename Setup sheet to Properties and remove print features and setup notes.
- [x] Add job-wide maximum spindle speed, coolant mode, and clearance settings to Properties.
- [x] Deselect the selected section by clicking outside the stock.
- [x] Keep operation type selection in the project tree; show new operation properties after creation
- [x] Move Stock and Origin into the Job tree.
- [x] Add stock material choices: Aluminium, Steel, PTFE and PEEK.
- [x] Add Job properties under Job.
- [x] Add a Job name saved in the project file.
- [x] Store feed and spindle speed per tool and use tool feed for all operation previews.
- [x] Select whole-part or custom-area containment for roughing and profiling.
- [x] Simulate operations in order with a fixed-view tool animation and remaining-stock timeline.
- [x] Add LibLathe previews for roughing, profiling, grooving, and drilling.
- [x] Expose the main pass, finish, clearance, feed, allowance, and drill settings.
- [x] Save and reopen a project, including stock, origin, sections, tools, and operations.
- [x] Let the Project panel collapse without losing the current selection.
- [x] Postprocess LinuxCNC G-code with tool changes and feed-based cutting-time estimates.
- [x] Configure named LinuxCNC turning profiles with editable X mode and file extension.
- [x] Select Part front, Stock front, or Chuck face as the Z0 reference, with a preserved editable offset.
- [x] Add tool management, tool table with feeds and speeds
- [x] Add containment selection for operations
- [x] Add post processor support with tool changes (default LinuxCNC)
- [x] Add time estimation for operations
- [x] Ensure good code structure and maintainability
- [x] Improve user interface and user experience
- [x] Add snapping when resizing part sections
- [x] Allow to change section from graphical view
- [x] Add per-joint fillet radii between part sections
- [x] Edit section-end corners with right-click fillets and chamfers
- [x] Show section lengths between axial adjustment handles
- [x] Show the diameter beside its handle on hover or drag
- [x] Add per-section + controls to insert before or after a section
- [x] Show angle of taper when editing
- [x] Design a UX for graphical radii and chamfer
- [x] Change fillet / chamfer form labels to icons
- [x] operations store their generated path and visualise the path when selected
- [x] Enable remaining stock visualization replacing stock preview after each operation is added
- [x] Add origin options: Part, Stock, Chuck
- [x] move feed and speed to the tool
