// Cities of the Northeast and the Midwest, added 2026-12-26.
import { R } from './kit.mjs';
export const CITIES = [
  { id: 'baltimore', name: 'Baltimore', st: 'MD', hub: 'Inner Harbor', run: [
    R('harbor-canton', 'Harbor Promenade to Canton', 'Brick piers, tall ships and rowhouses', 'Sunrise over the water', 'Bricks and planks: slick when wet.', 'Light Rail to Convention Center, or free Charm City buses', `
Inner Harbor | 39.2855,-76.6115 | Historic ships and the aquarium
Fells Point | 39.2820,-76.5930 | Cobbled port from the 1700s
Canton Waterfront Park | 39.2770,-76.5715 | Open view of the harbor
Patterson Park Pagoda | 39.2905,-76.5835 | Iron tower from 1891 on the hill`),
    R('fort-mchenry', 'Federal Hill and Fort McHenry', 'The flag that became the anthem', 'Morning, before the tour buses', 'City streets, then a car-free path by the water around the fort.', 'Light Rail to Convention Center, or free Charm City buses', `
Inner Harbor | 39.2855,-76.6115 | Historic ships and the aquarium
Federal Hill Park | 39.2797,-76.6085 | The classic view of downtown
Fort McHenry | 39.2633,-76.5798 | Star fort that held out in 1814
Latrobe Park | 39.2672,-76.5940 | Water and restrooms`),
    R('druid-hill', 'Druid Hill, Hampden and Johns Hopkins', 'A lake, a mill town and a campus on the hill', 'Weekend mornings', 'Hilly. The lake path is wide and flat.', 'Metro to Mondawmin, or Light Rail to Woodberry', `
Rawlings Conservatory | 39.3185,-76.6458 | Glass palm house from 1888
Druid Lake | 39.3180,-76.6375 | Loop with the skyline behind
Hampden | 39.3310,-76.6320 | Cafes on 36th Street, known as the Avenue
Johns Hopkins University | 39.3289,-76.6205 | Brick quads and the art museum next door`),
  ], ride: [
    R('ba-trail', 'B&A Trail', 'Railroad line from Glen Burnie almost to Annapolis', 'Weekday mornings', 'Flat and shaded. Many small crossings.', 'Light Rail to Cromwell', `
Glen Burnie | 39.1650,-76.6250 | North end of the trail, near the light rail
Earleigh Heights Ranger Station | 39.0972,-76.5695 | Old store with water and restrooms
Severna Park | 39.0700,-76.5450 | Coffee by the old station
Arnold | 39.0320,-76.5080 | Woods near the Severn River, turn back`, 'ob'),
    R('bwi-loop', 'BWI Trail Loop', 'All around the airport, with planes overhead', 'Clear afternoons, for the landings', 'Rolling, with some road crossings.', 'Light Rail to BWI Business District', `
Thomas A. Dixon Jr. Aircraft Observation Area | 39.1608,-76.6624 | Playground at the end of the runway
BWI Rail Station | 39.1921,-76.6893 | Amtrak stop, on a short side path
Andover Park | 39.1960,-76.6660 | Shady park with water
Friendship Park | 39.1656,-76.6385 | Side trail to the ball fields`, [0, [39.1593, -76.6889], [39.1705, -76.6944], 1, [39.1903, -76.6808], 2, [39.1865, -76.6533], -3, 0]),
  ] },
  { id: 'pittsburgh', name: 'Pittsburgh', st: 'PA', hub: 'Point State Park', terrain: 'steep', run: [
    R('three-rivers', 'The Point and the North Shore', 'Where three rivers meet, past two stadiums', 'Sunrise on the North Shore', 'Flat. The low wharf floods in spring.', 'The T to Gateway', `
Point State Park | 40.4416,-80.0125 | Fountain at the meeting of the rivers
Acrisure Stadium | 40.4468,-80.0158 | Home of the Steelers
Mister Rogers statue | 40.4449,-80.0139 | He ties his shoes and looks at downtown
Roberto Clemente Bridge | 40.4460,-80.0030 | Yellow bridge by the ballpark
Washington’s Landing | 40.4651,-79.9768 | Island with tennis courts and a loop, turn back`, 'ob'),
    R('schenley-park', 'Schenley Park and Oakland', 'Glass houses, hollows and two campuses', 'Mornings, all year', 'Hills and some stairs.', 'Buses 61 and 71 to Oakland', `
Schenley Plaza | 40.4425,-79.9530 | Lawn below the Cathedral of Learning
Phipps Conservatory | 40.4390,-79.9475 | Glasshouse from 1893
Panther Hollow Lake | 40.4370,-79.9490 | Down in the valley
Schenley Oval | 40.4329,-79.9425 | Track and skyline view
Carnegie Mellon University | 40.4441,-79.9429 | Statue that walks into the sky`),
    R('south-side', 'South Side and the Hot Metal Bridge', 'Steel-era bridges and the river trail', 'Weekday mornings', 'Flat, paved and lit in part.', 'The T to Station Square or First Avenue', `
Smithfield Street Bridge | 40.4350,-80.0020 | Lens-shaped trusses from 1883
South Side Riverfront Park | 40.4330,-79.9780 | Boat ramp and lawn
Hot Metal Bridge | 40.4285,-79.9603 | Ladles of melted iron crossed here
Eliza Furnace Trail | 40.4335,-79.9740 | Back along the parkway`),
  ], ride: [
    R('great-allegheny', 'Great Allegheny Passage to Kennywood', 'The first miles of the trail to Washington, DC', 'Weekend mornings', 'Flat rail trail with bridges over the mills. Trains close by.', 'The T to Gateway', `
Point State Park | 40.4416,-80.0125 | Mile zero of the trail
Hot Metal Bridge | 40.4244,-79.9587 | Ladles of melted iron crossed here
The Waterfront | 40.4110,-79.9120 | Shops where the Homestead mill stood
Kennywood | 40.3894,-79.8633 | Wooden roller coasters above the path, turn back`, [0, 1, [40.4204, -79.9555], [40.3983, -79.9260], [40.4088, -79.9184], 2, -3, 2, [40.4088, -79.9184], [40.3983, -79.9260], [40.4204, -79.9555], 1, 0]),
    R('rivers-and-hills', 'Millvale, Highland Park and Oakland', 'River trail out, city hills back', 'Sunday mornings', 'Real hills and rough streets on the way back.', 'The T to Gateway', `
Point State Park | 40.4416,-80.0125 | Fountain at the meeting of the rivers
Millvale Riverfront Park | 40.4721,-79.9719 | End of the river trail, with a bakery nearby
Allegheny Cemetery | 40.4700,-79.9560 | Stone gate in Lawrenceville
Highland Park | 40.4779,-79.9109 | Reservoir loop and gardens
Mellon Park | 40.4535,-79.9168 | Walled garden with lights in the lawn
Schenley Plaza | 40.4425,-79.9530 | Lawn below the Cathedral of Learning`),
  ] },
  { id: 'cleveland', name: 'Cleveland', st: 'OH', hub: 'Public Square', run: [
    R('edgewater', 'Over the River to Edgewater', 'High bridge, then the beach with the script sign', 'Sunset at Edgewater', 'Wind from the lake. Traffic on Detroit Avenue: use the sidewalk.', 'RTA Rapid to Tower City', `
Public Square | 41.4995,-81.6939 | Square with a fountain and ice rink
Detroit-Superior Bridge | 41.4935,-81.7040 | Arch bridge over the Cuyahoga
Gordon Square | 41.4845,-81.7295 | Theaters and cafes
Edgewater Park | 41.4895,-81.7395 | Beach and skyline, turn back`, 'ob'),
    R('cultural-gardens', 'Cultural Gardens and Wade Lagoon', 'More than 30 gardens, one for each people of the city', 'Spring and fall', 'Paved path below street level. The lake end crosses a busy road.', 'RTA Red Line to Little Italy, or HealthLine', `
Wade Lagoon | 41.5075,-81.6115 | Mirror of the art museum
Cleveland Museum of Art | 41.5090,-81.6115 | Free, with a glass atrium
Cleveland Cultural Gardens | 41.5292,-81.6279 | Statues and terraces along the creek
Rockefeller Park Greenhouse | 41.5371,-81.6286 | Orchids and a Japanese garden, turn back`, 'ob'),
    R('rocky-river', 'Rocky River Reservation', 'Shale cliffs and forest in the Emerald Necklace', 'October', 'Flat paved path. Floods after storms.', 'By car: lots in the reservation', `
Scenic Park | 41.4800,-81.8330 | Marina below the bridge
Rocky River Reservation | 41.4675,-81.8189 | Cliffs over the water
Big Met Golf Course | 41.4465,-81.8385 | Path between river and fairways, turn back`, [0, [41.4773, -81.8270], [41.4675, -81.8189], [41.4574, -81.8229], [41.4520, -81.8317], -2, [41.4520, -81.8317], [41.4574, -81.8229], [41.4675, -81.8189], [41.4773, -81.8270], 0]),
  ], ride: [
    R('emerald-necklace', 'Emerald Necklace to Berea Falls', 'A whole valley of forest under the airport', 'October mornings', 'The path is shared: slow down near picnic areas.', 'By car: lots in the reservation', `
Scenic Park | 41.4800,-81.8330 | Marina below the bridge
Mastick Woods | 41.4334,-81.8443 | Forest and old farms
Rocky River Nature Center | 41.4110,-81.8830 | Fossil fish, water and restrooms
Berea Falls | 41.3750,-81.8640 | Waterfall under stone bridges, turn back`, 'ob'),
    R('towpath', 'Ohio and Erie Canal Towpath', 'From the steel mills to the canal locks', 'Weekend mornings', 'Paved, with a short climb out of the Flats. Industrial at first.', 'RTA Rapid to Tower City', `
Public Square | 41.4995,-81.6939 | Square with a fountain and ice rink
Steelyard Commons | 41.4610,-81.6900 | Trail between mill and shops
CanalWay Center | 41.4180,-81.6400 | Museum, water and restrooms
Rockside Station | 41.3930,-81.6290 | Scenic railroad stop, turn back`, 'ob'),
  ] },
  { id: 'columbus', name: 'Columbus', st: 'OH', hub: 'Bicentennial Park, Scioto Mile', terrain: 'flat', run: [
    R('german-village', 'Scioto Mile and German Village', 'Fountains, brick streets and a bookstore of 32 rooms', 'Weekend mornings', 'Bricks are uneven: watch your step.', 'COTA buses to High and Rich', `
Bicentennial Park | 39.9560,-83.0040 | Fountains by the river
COSI | 39.9595,-83.0075 | Science museum across the water
Scioto Audubon Metro Park | 39.9470,-83.0078 | Climbing wall and wetlands
Schiller Park | 39.9430,-82.9930 | Shakespeare in summer
German Village | 39.9465,-82.9945 | Brick houses from the 1800s`),
    R('olentangy-roses', 'Ohio Stadium to the Park of Roses', 'The river trail through campus', 'June, for the roses', 'Flat and paved. Crowded on game days.', 'COTA 2 to the university', `
Ohio Stadium | 40.0017,-83.0197 | The Horseshoe, from 1922
Tuttle Park | 40.0110,-83.0180 | Trail access and restrooms
Clinton Como Park | 40.0266,-83.0228 | Woods by the river
Columbus Park of Roses | 40.0440,-83.0275 | 12,000 roses, free, turn back`, 'ob'),
    R('franklin-park', 'Franklin Park and Bexley', 'A palm house and a quiet old suburb', 'Any morning', 'Tree-lined sidewalks.', 'COTA 10 on Broad Street', `
Franklin Park Conservatory | 39.9660,-82.9535 | Palm house from 1895
Wolfe Park | 39.9657,-82.9481 | Trail along Alum Creek
Capital University | 39.9560,-82.9370 | Small brick campus
Jeffrey Mansion | 39.9719,-82.9410 | Mansion park with a creek`, [0, 1, 2, [39.9622, -82.9353], [39.9696, -82.9353], 3, 0]),
  ], ride: [
    R('olentangy-trail', 'Olentangy Trail', 'Downtown to Worthington by the river', 'Weekday mornings', 'Floods in a few low spots. Busy through campus.', 'COTA buses to High and Rich', `
Bicentennial Park | 39.9560,-83.0040 | Fountains by the river
Ohio Stadium | 40.0017,-83.0197 | The Horseshoe, from 1922
Columbus Park of Roses | 40.0440,-83.0275 | 12,000 roses, free
Antrim Park | 40.0790,-83.0360 | Lake loop in an old quarry
Worthington Hills | 40.1200,-83.0330 | End of the trail, turn back`, 'ob'),
    R('alum-creek', 'Alum Creek Trail', 'Bridges and woods from Three Creeks to Easton', 'Spring and fall', 'Smooth, with award-winning wooden bridges that are slick in the rain.', 'By car: free lots at Three Creeks', `
Three Creeks Metro Park | 39.9010,-82.9111 | Where three creeks meet
Nelson Park | 39.9746,-82.9461 | Old bridge and shade
Easton Town Center | 40.0510,-82.9150 | Shops and coffee
Strawberry Farms Park | 40.0721,-82.9204 | Turn back near Westerville`, 'ob'),
  ] },
  { id: 'cincinnati', name: 'Cincinnati', st: 'OH', hub: 'Smale Riverfront Park', run: [
    R('river-bridges', 'Two States, Two Bridges', 'The Roebling bridge, Covington and Newport', 'Sunset, from the Kentucky side', 'Short ramps at the bridges. Floods in spring close the low paths.', 'Streetcar to The Banks', `
Smale Riverfront Park | 39.0960,-84.5115 | Swings with a view
John A. Roebling Suspension Bridge | 39.0922,-84.5096 | Opened in 1867, before the Brooklyn Bridge
Covington | 39.0885,-84.5085 | Murals and old houses
Newport on the Levee | 39.0945,-84.4965 | Restaurants and an aquarium
Sawyer Point Park | 39.1016,-84.4979 | Flying pigs on columns`),
    R('eden-park', 'Mount Adams and Eden Park', 'Overlooks, a glasshouse and the art museum', 'Morning, for the sun on the river', 'Steep. Stairs on Mount Adams.', 'Streetcar to Washington Park', `
Washington Park | 39.1090,-84.5180 | Fountains before the Music Hall
Mount Adams | 39.1085,-84.4980 | Hill of narrow streets
Eden Park Overlook | 39.1155,-84.4895 | The river from above
Krohn Conservatory | 39.1150,-84.4900 | Orchids and butterflies
Cincinnati Art Museum | 39.1144,-84.4968 | Free, on top of the hill`),
    R('lunken', 'Lunken Airport Trail', 'A flat loop around an old airfield', 'Any morning', 'Paved and measured. Little shade.', 'By car: lots at Lunken Playfield', `
Lunken Airport Playfield | 39.1115,-84.4222 | Playground, water and restrooms
Lunken levee | 39.1025,-84.4118 | Path on top of the levee, by the runways
South end of the airfield | 39.0870,-84.4219 | Small planes overhead
Wilmer Avenue side | 39.1010,-84.4293 | Back past the old terminal from the 1930s`, [0, [39.1110, -84.4126], [39.1073, -84.4077], 1, [39.0933, -84.4164], 2, [39.0970, -84.4262], 3, 0]),
  ], ride: [
    R('loveland', 'Little Miami Scenic Trail from Loveland', 'A shaded river trail between small towns', 'Weekday mornings, with ice cream after', 'Flat rail trail. Crowded near Loveland on weekends.', 'By car: free lots in Loveland', `
Loveland | 39.2690,-84.2610 | Bike town on the river
Foster | 39.3170,-84.2440 | Below the tall highway bridges
South Lebanon | 39.3690,-84.2130 | Quiet stop by the water
Morrow | 39.3540,-84.1270 | Old station and a cafe, turn back`, 'ob'),
    R('lunken-milford', 'Lunken to Milford', 'Fields, a new bridge and a river town', 'Weekend mornings', 'Paved all the way. One stretch beside a busy road.', 'By car: lots at Lunken Playfield', `
Lunken Airport Playfield | 39.1115,-84.4222 | Playground, water and restrooms
Newtown | 39.1292,-84.3650 | Little Miami trail
Avoca Park | 39.1391,-84.3419 | Trailhead in the woods
Milford | 39.1720,-84.2960 | Brewery and shops, turn back`, [0, [39.1158, -84.3897], [39.1230, -84.3778], 1, [39.1379, -84.3527], 2, -3, 2, [39.1379, -84.3527], 1, [39.1230, -84.3778], [39.1158, -84.3897], 0]),
  ] },
  { id: 'detroit', name: 'Detroit', st: 'MI', hub: 'Hart Plaza', terrain: 'flat', run: [
    R('riverwalk', 'Detroit Riverwalk and Dequindre Cut', 'The river, murals and the market', 'Saturday mornings, when Eastern Market is open', 'Wide, flat and lit.', 'QLine or People Mover downtown', `
Hart Plaza | 42.3280,-83.0445 | Joe Louis fist nearby, Canada across the river
William G. Milliken State Park | 42.3340,-83.0270 | Lighthouse and wetlands
Dequindre Cut | 42.3400,-83.0290 | Old rail trench full of art
Eastern Market | 42.3480,-83.0405 | Sheds from the 1800s
Campus Martius Park | 42.3316,-83.0466 | Beach in summer, ice in winter`),
    R('belle-isle', 'Belle Isle', 'An island park between two countries', 'Sunrise on the east end', 'Flat, with little traffic. Cars need a park pass; runners do not.', 'By car or bus over the bridge', `
Belle Isle Aquarium | 42.3363,-82.9852 | Green-tiled aquarium from 1904
Belle Isle Casino | 42.3346,-82.9954 | Center of the island, with water
James Scott Memorial Fountain | 42.3350,-82.9993 | Marble fountain facing downtown
Sunset Point | 42.3340,-83.0010 | The skyline over the water
William Livingstone Memorial Light | 42.3470,-82.9543 | The only marble lighthouse in the country`, [0, 1, 2, 3, [42.3367, -82.9792], -4, [42.3471, -82.9631], [42.3477, -82.9746], [42.3425, -82.9799], 0]),
    R('corktown', 'Corktown and Michigan Central', 'The station that came back to life', 'Weekend mornings', 'City sidewalks.', 'QLine or People Mover downtown', `
Campus Martius Park | 42.3316,-83.0466 | Beach in summer, ice in winter
Michigan Central Station | 42.3289,-83.0776 | Opened again in 2024 after 36 years
The Corner Ballpark | 42.3320,-83.0690 | Where Tiger Stadium stood
Ralph C. Wilson Jr. Centennial Park | 42.3220,-83.0623 | New riverfront park
Hart Plaza | 42.3280,-83.0445 | Joe Louis fist nearby, Canada across the river`),
  ], ride: [
    R('belle-isle-riverwalk', 'Riverwalk and Two Laps of Belle Isle', 'The river, then the island twice', 'Weekend mornings', 'Flat and windy. The bridge has a bike lane.', 'QLine or People Mover downtown', `
Hart Plaza | 42.3280,-83.0445 | Joe Louis fist nearby, Canada across the river
Gabriel Richard Park | 42.3470,-82.9990 | Fishing pier by the bridge
James Scott Memorial Fountain | 42.3350,-82.9993 | Marble fountain facing downtown
Sunset Point | 42.3340,-83.0010 | The skyline over the water
William Livingstone Memorial Light | 42.3470,-82.9543 | Lighthouse on the east end
Belle Isle Aquarium | 42.3363,-82.9852 | Green-tiled aquarium from 1904
Dequindre Cut | 42.3400,-83.0290 | Old rail trench full of art`, [0, 1, 2, 3, [42.3367, -82.9792], -4, [42.3471, -82.9631], [42.3477, -82.9746], [42.3425, -82.9799], 2, 3, [42.3367, -82.9792], [42.3471, -82.9631], [42.3477, -82.9746], [42.3425, -82.9799], 1, 6, 0]),
    R('hines-park', 'Hines Park', 'A long green valley from Dearborn Heights to Northville', 'Saturdays in summer, when part of the drive closes to cars', 'Paved path beside the drive. It floods after storms.', 'By car: free lots along Hines Drive', `
Warrendale Recreation Area | 42.3430,-83.2682 | Parking, restrooms and a shelter
Nankin Mills | 42.3490,-83.3690 | Mill where Henry Ford made engraving plates
Newburgh Lake | 42.3650,-83.4180 | Water, boats and benches
Wilcox Lake | 42.3760,-83.4530 | Turn back in Plymouth`, 'ob'),
  ] },
  { id: 'indianapolis', name: 'Indianapolis', st: 'IN', hub: 'Monument Circle', terrain: 'flat', run: [
    R('canal-cultural-trail', 'Canal Walk and Cultural Trail', 'The sunken canal, a state park and Mass Ave', 'Before 9 am', 'Flat, wide and well signed.', 'IndyGo Red Line to Monument Circle area', `
Monument Circle | 39.7684,-86.1581 | 87 m limestone monument from 1902
Indiana Central Canal | 39.7765,-86.1645 | Walk at water level
White River State Park | 39.7677,-86.1762 | Museums and lawns
Fountain Square | 39.7520,-86.1400 | Old theater and diners
Bottleworks District | 39.7790,-86.1455 | Coca-Cola plant in white tile`),
    R('broad-ripple', 'Broad Ripple, the Canal and Butler', 'A village, a towpath and a campus', 'Weekend mornings', 'The towpath is fine gravel under trees.', 'IndyGo Red Line to Broad Ripple', `
Broad Ripple Park | 39.8710,-86.1325 | Park on the river
Central Canal Towpath | 39.8600,-86.1600 | Turtles and herons
Butler University | 39.8405,-86.1695 | Gardens and a bell tower
Hinkle Fieldhouse | 39.8435,-86.1670 | Basketball temple from 1928
Monon Trail | 39.8560,-86.1410 | Back on the rail trail`),
    R('white-river', 'White River to Riverside Park', 'Along the river to a big old park', 'Mornings', 'Paved. Quiet in the middle: go by day.', 'IndyGo Red Line downtown', `
White River State Park | 39.7677,-86.1762 | Museums and lawns
Indianapolis Zoo | 39.7665,-86.1790 | Across the footbridge
White River Trail | 39.7830,-86.1860 | Between the river and the campus
Riverside Park | 39.8030,-86.1890 | Largest old park in the city, turn back`, 'ob'),
  ], ride: [
    R('monon-carmel', 'Monon Trail to Carmel', 'From the Circle to the arts district up north', 'Weekday mornings', 'Very popular: slow down in Broad Ripple. Lights and bridges at the big roads.', 'IndyGo Red Line downtown', `
Monument Circle | 39.7684,-86.1581 | 87 m limestone monument from 1902
Bottleworks District | 39.7790,-86.1455 | Coca-Cola plant in white tile
Broad Ripple | 39.8690,-86.1415 | Cafes on the trail
Nora | 39.9110,-86.1370 | Bridge over the White River nearby
Carmel Arts & Design District | 39.9780,-86.1285 | Statues and coffee, turn back`, 'ob'),
    R('fall-creek', 'Fall Creek to Fort Harrison', 'Creek woods to an old army post', 'Spring and fall', 'Some street links near the city. The state park charges a small fee.', 'IndyGo Red Line to Broad Ripple', `
Broad Ripple | 39.8690,-86.1415 | Cafes on the trail
Skiles Test Nature Park | 39.8721,-86.0497 | Woods and meadows
Fall Creek Greenway | 39.8650,-86.0400 | Path above the creek
Fort Harrison State Park | 39.8720,-86.0170 | Lakes and tall trees, turn back`, 'ob'),
  ] },
  { id: 'st-louis', name: 'St. Louis', st: 'MO', hub: 'Forest Park', run: [
    R('forest-park', 'Forest Park', 'The 1904 fairground, larger than Central Park', 'Mornings, all year', 'Paved lane and a soft one side by side. Mild hills.', 'MetroLink to Forest Park-DeBaliviere', `
Missouri History Museum | 38.6453,-90.2858 | Free, with a copy of the Spirit of St. Louis
The Muny | 38.6400,-90.2825 | Outdoor theater since 1917
Jewel Box | 38.6353,-90.2803 | Greenhouse of stepped glass
Saint Louis Zoo | 38.6350,-90.2905 | Free, one of the best
Art Hill | 38.6415,-90.2945 | The Grand Basin below the museum`),
    R('gateway-arch', 'The Arch and Downtown', 'Under the Arch and through the old city', 'Sunrise over the river', 'City sidewalks. Go by day.', 'MetroLink to 8th & Pine or Laclede’s Landing', `
Gateway Arch | 38.6247,-90.1848 | 192 m of steel, from 1965
Eads Bridge | 38.6290,-90.1800 | First big steel bridge, from 1874
City Museum | 38.6335,-90.2005 | A playground made of old buildings
Union Station | 38.6285,-90.2075 | Train hall with a wheel and an aquarium
Busch Stadium | 38.6226,-90.1928 | Home of the Cardinals
Citygarden | 38.6272,-90.1930 | Sculptures you can climb on`),
    R('tower-grove', 'Tower Grove and the Botanical Garden', 'Victorian pavilions and brick neighborhoods', 'Saturday, with the farmers market', 'Flat park lanes, then sidewalks on the Hill.', 'Bus 70 on Grand Boulevard', `
Tower Grove Park | 38.6060,-90.2560 | Painted pavilions from the 1870s
Missouri Botanical Garden | 38.6128,-90.2594 | Dome greenhouse, since 1859
The Hill | 38.6170,-90.2760 | Italian bakeries
Compton Hill Water Tower | 38.6150,-90.2385 | Tower from 1898 in a small park`),
  ], ride: [
    R('chain-of-rocks', 'Mississippi Riverfront Trail', 'From the Arch along the river, past bridges and barges', 'Weekend days, in company', 'Industrial and lonely for long stretches: ride by day and with others. No water. The part beyond, to the Old Chain of Rocks Bridge, is closed for repairs until about January 2027.', 'MetroLink to Laclede’s Landing', `
Gateway Arch | 38.6247,-90.1848 | 192 m of steel, from 1965
Merchants Bridge | 38.6750,-90.1895 | Rail bridge over the path
Mary Meachum Freedom Crossing | 38.6766,-90.1910 | Underground Railroad site by the river
Riverfront Trail, north | 38.7191,-90.2173 | Behind the floodwall, turn back`, [0, 2, [38.6964, -90.2107], -3, [38.6964, -90.2107], 2, 0]),
    R('grants-trail', 'Grant’s Trail', 'Past Grant’s home and the Clydesdales', 'Mornings, all year', 'Flat and paved, with street crossings.', 'By car: free lots at Orlando Gardens', `
River des Peres | 38.5480,-90.2880 | East end of the trail
Ulysses S. Grant National Historic Site | 38.5512,-90.3520 | His farmhouse, painted green
Whitecliff Park | 38.5573,-90.3621 | Quarry pond with water
Kirkwood | 38.5801,-90.4069 | End of the trail, turn back`, [0, [38.5358, -90.3010], [38.5282, -90.3017], [38.5306, -90.3305], [38.5336, -90.3396], 1, [38.5627, -90.3769], -3, [38.5627, -90.3769], 1, [38.5336, -90.3396], [38.5306, -90.3305], [38.5282, -90.3017], [38.5358, -90.3010], 0]),
  ] },
  { id: 'milwaukee', name: 'Milwaukee', st: 'WI', hub: 'Milwaukee Art Museum', run: [
    R('lakefront', 'Lakefront to North Point', 'The white wings, the beach and the bluff', 'Sunrise over Lake Michigan', 'Cold wind from the lake. One climb to Lake Park.', 'The Hop streetcar, 1 km away', `
Milwaukee Art Museum | 43.0401,-87.8972 | Wings that open at 10 am
Veterans Park | 43.0463,-87.8927 | Kites and a lagoon
Bradford Beach | 43.0605,-87.8735 | City beach with frozen custard
North Point Lighthouse | 43.0657,-87.8710 | Tower from 1888 in the park
Lake Park | 43.0680,-87.8690 | Olmsted’s ravines and bridges, turn back`, 'ob'),
    R('riverwalk-east-side', 'RiverWalk, Brady Street and the East Side', 'The bronze Fonz, breweries and a river forest', 'Weekend mornings', 'Planks downtown, then an old rail line.', 'The Hop to City Hall', `
Milwaukee City Hall | 43.0419,-87.9097 | Tallest building in the country in 1895
The Bronze Fonz | 43.0410,-87.9105 | Thumbs up from Happy Days
Beerline Trail | 43.0590,-87.9030 | Old brewery railroad
Riverside Park | 43.0695,-87.8905 | Urban forest over the river
Brady Street | 43.0530,-87.8950 | Italian delis and coffee`),
    R('south-shore', 'South Shore and Bay View', 'Bluff parks with the skyline across the water', 'Early, for the light', 'Rolling path on top of the bluffs.', 'Bus 15 on Kinnickinnic Avenue', `
South Shore Park | 42.9933,-87.8809 | Pavilion, marina and beer garden
Bay View Park | 42.9847,-87.8669 | Bluff over the lake
Sheridan Park | 42.9631,-87.8467 | Pool and lake views, turn back`, 'ob'),
  ], ride: [
    R('oak-leaf-north', 'Oak Leaf Trail North', 'Rail trail and river parks to Brown Deer', 'Summer mornings', 'Two trails cross at Estabrook: follow the signs for Brown Deer.', 'The Hop streetcar, 1 km away', `
Milwaukee Art Museum | 43.0401,-87.8972 | Wings that open at 10 am
Riverside Park | 43.0695,-87.8905 | Urban forest over the river
Estabrook Park | 43.0965,-87.9015 | Beer garden and rapids
Kletzsch Park | 43.1364,-87.9300 | Falls on the Milwaukee River
Brown Deer Park | 43.1570,-87.9516 | Turn back at the pond`, 'ob'),
    R('oak-leaf-south', 'Oak Leaf Trail South', 'Harbor, bluffs and forest to Grant Park', 'Weekend mornings', 'Port streets for 3 km after downtown. Then lake views.', 'The Hop streetcar, 1 km away', `
Lakeshore State Park | 43.0341,-87.8963 | Harbor meadow beside the art museum
South Shore Park | 42.9933,-87.8809 | Pavilion, marina and beer garden
Sheridan Park | 42.9631,-87.8467 | Pool and lake views
Grant Park | 42.9183,-87.8466 | Beech forest and a covered bridge, turn back`, [0, [43.0311, -87.9100], [43.0232, -87.9112], [43.0141, -87.9112], [43.0058, -87.8915], 1, 2, -3, 2, 1, [43.0058, -87.8915], [43.0141, -87.9112], [43.0232, -87.9112], [43.0311, -87.9100], 0]),
  ] },
  { id: 'madison', name: 'Madison', st: 'WI', hub: 'Monona Terrace', run: [
    R('picnic-point', 'Memorial Union to Picnic Point', 'The lakeshore path to a long wooded point', 'Sunrise or sunset at the tip', 'Gravel path. No bikes past the gate.', 'Metro buses to campus', `
Memorial Union Terrace | 43.0763,-89.4000 | Sunburst chairs on Lake Mendota
Howard Temin Lakeshore Path | 43.0781,-89.4092 | Trees by the water
Picnic Point | 43.0895,-89.4155 | Fire rings and the city across the lake, turn back`, [0, 1, [43.0783, -89.4159], [43.0799, -89.4247], -2, [43.0799, -89.4247], [43.0783, -89.4159], 1, 0], { join: [[43.08449, -89.42865, 43.08413, -89.42874]] }),
    R('arboretum', 'Vilas Park and the Arboretum', 'All the way around Lake Wingra, prairie to coffee shops', 'May, for the lilacs', 'Road shared with slow cars in the Arboretum.', 'Bus to Vilas Park Zoo', `
Vilas Park | 43.0590,-89.4130 | Free zoo and a beach
Edgewood College | 43.0600,-89.4230 | Oaks and mounds on the north shore
UW Arboretum Visitor Center | 43.0410,-89.4295 | The oldest restored prairie
Monroe Street | 43.0580,-89.4300 | Shops and coffee`, [0, [43.0547, -89.4095], [43.0497, -89.4151], [43.0455, -89.4220], 2, [43.0382, -89.4368], [43.0439, -89.4438], [43.0518, -89.4369], 3, [43.0581, -89.4231], 0]),
    R('capitol-monona-bay', 'The Capitol and Monona Bay', 'The dome, the terrace and a small bay', 'Saturday, with the farmers market', 'One short hill to the Capitol.', 'Metro buses to Capitol Square', `
Wisconsin State Capitol | 43.0747,-89.3842 | Granite dome, free to climb
Monona Terrace | 43.0717,-89.3805 | Frank Lloyd Wright’s idea, built in 1997
Brittingham Park | 43.0630,-89.3985 | Boats and a beach
Bernie’s Beach | 43.0560,-89.3920 | South side of the bay
John Nolen Drive path | 43.0562,-89.3819 | The skyline over Lake Monona`, [0, 1, 4, 3, 2, 0]),
  ], ride: [
    R('lake-monona', 'Lake Monona Loop', 'The ride everyone in Madison does', 'Sunday mornings', 'Half paths, half quiet streets: follow the signs.', 'Metro buses to Capitol Square', `
Monona Terrace | 43.0717,-89.3805 | Frank Lloyd Wright’s idea, built in 1997
Olin Park | 43.0549,-89.3781 | The skyline over the lake
Winnequah Park | 43.0655,-89.3456 | Lagoon in Monona
Olbrich Botanical Gardens | 43.0925,-89.3345 | Thai pavilion and roses
Yahara Place Park | 43.0871,-89.3519 | Swimming spot`, [0, 1, [43.0459, -89.3641], [43.0474, -89.3564], [43.0503, -89.3423], [43.0586, -89.3423], 2, [43.0708, -89.3373], [43.0739, -89.3290], [43.0827, -89.3246], [43.0861, -89.3261], [43.0894, -89.3295], 3, 4, 0]),
    R('capital-city', 'Capital City Trail', 'Marsh, prairie and the lake, almost without cars', 'Summer mornings', 'State trail pass needed on the southern part, sold online and at the trail.', 'Metro buses to Capitol Square', `
Monona Terrace | 43.0717,-89.3805 | Frank Lloyd Wright’s idea, built in 1997
Olin Park | 43.0549,-89.3781 | The skyline over the lake
Capital Springs Recreation Area | 43.0156,-89.3590 | Wetlands by the Nine Springs
McKee Farms Park | 43.0106,-89.4333 | Water and splash pad in Fitchburg
Wingra Park | 43.0567,-89.4263 | Boats on the small lake`),
  ] },
];
