
require("dotenv").config();

const express = require("express");
const app = express();
if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
}
const mongoose = require("mongoose");
const Listing = require("./models/listing.js");
const User = require("./models/user.js");
const Booking = require("./models/booking.js");
const Review = require("./models/review.js");

const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");

const passport = require("passport");
const LocalStrategy = require("passport-local");
const session = require("express-session");
const MongoStore = require("connect-mongo").default || require("connect-mongo");
const flash = require("connect-flash");

const upload = require("./middleware/upload");
const { cloudinary } = require("./config/cloudinary");

const mongoURI = process.env.MONGO_URL;
const PORT = process.env.PORT || 8080;
// ===============================
// BASIC MIDDLEWARE
// ===============================

app.use(express.urlencoded({ extended: true }));
app.use(methodOverride("_method"));
app.use(express.static(path.join(__dirname, "public")));

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.engine("ejs", ejsMate);

// ===============================
// SESSION CONFIGURATION
// ===============================

const store = MongoStore.create({
    mongoUrl: mongoURI,
    collectionName: "sessions",
    ttl: 7 * 24 * 60 * 60
});

store.on("error", (err) => {
    console.log("Session Store Error:", err);
});


const sessionOptions = {
    store,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        expires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        maxAge: 7 * 24 * 60 * 60 * 1000,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax"
    }
};

app.use(session(sessionOptions));
app.use(flash());

// ===============================
// PASSPORT CONFIGURATION
// ===============================

app.use(passport.initialize());
app.use(passport.session());

passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

// ===============================
// LOCAL VARIABLES FOR EJS
// ===============================

app.use((req, res, next) => {
    // console.log("LOGGED IN USER:", req.user ? {
    //     username: req.user.username,
    //     role: req.user.role,
    //     isHost: req.user.isHost
    // } : "Not logged in");

    res.locals.success = req.query.success || req.flash("success")[0] || "";
    res.locals.error = req.query.error || req.flash("error")[0] || "";
    res.locals.currUser = req.user;

    next();
});

// ===============================
// LISTING VALIDATION
// ===============================

function validateListing(data) {

    if (!data.title || data.title.trim().length < 3) {
        return "Title must contain at least 3 characters.";
    }

    if (!data.description || data.description.trim().length < 10) {
        return "Description must contain at least 10 characters.";
    }

    if (!Number.isFinite(data.price) || data.price <= 0) {
        return "Price must be greater than 0.";
    }

    if (!data.location || !data.location.trim()) {
        return "Location is required.";
    }

    if (!data.country || !data.country.trim()) {
        return "Country is required.";
    }

    const validCategories = [
        "Beach",
        "Mountain",
        "Villa",
        "Apartment",
        "House",
        "Cabin",
        "Other"
    ];

    if (data.category && !validCategories.includes(data.category)) {
        return "Please select a valid property category.";
    }

    const hasLatitude = data.latitude !== undefined;
    const hasLongitude = data.longitude !== undefined;

    if (hasLatitude !== hasLongitude) {
        return "Please select a complete location on the map.";
    }

    if (hasLatitude) {
        if (
            !Number.isFinite(data.latitude) ||
            data.latitude < -90 ||
            data.latitude > 90
        ) {
            return "Invalid latitude.";
        }
    }

    if (hasLongitude) {
        if (
            !Number.isFinite(data.longitude) ||
            data.longitude < -180 ||
            data.longitude > 180
        ) {
            return "Invalid longitude.";
        }
    }

    return null;
}

// ===============================
// GET LISTING DATA
// ===============================

function getListingData(body) {

    const data = body.listing || body;

    const listingData = {
        title: data.title,
        description: data.description,
        price: Number(data.price),
        location: data.location,
        country: data.country,
        category: data.category || "Other"
    };

    const hasLatitude =
        data.latitude !== undefined && data.latitude !== "";

    const hasLongitude =
        data.longitude !== undefined && data.longitude !== "";

    if (hasLatitude) {
        listingData.latitude = Number(data.latitude);
    }

    if (hasLongitude) {
        listingData.longitude = Number(data.longitude);
    }

    return listingData;
}

// ===============================
// CLOUDINARY UPLOAD MIDDLEWARE
// ===============================

const uploadListingImage = (req, res, next) => {

    upload.single("listing[image]")(req, res, (err) => {

        if (err) {

            let message = err.message;

            if (err.code === "LIMIT_FILE_SIZE") {
                message = "Image size must be 5 MB or less.";
            }

            req.flash("error", message);

            const redirectPath = req.method === "PUT"
                ? `/listing/${req.params.id}/edit`
                : "/listing/new";

            return res.redirect(redirectPath);
        }

        next();
    });
};

// ===============================
// CLOUDINARY IMAGE DELETE HELPER
// ===============================

async function deleteCloudinaryImage(publicId) {

    if (
        publicId &&
        publicId !== "listingimage" &&
        publicId.startsWith("WanderLust_DEV/")
    ) {
        try {
            await cloudinary.uploader.destroy(publicId);
            console.log("Old Cloudinary image deleted:", publicId);

        } catch (err) {
            console.error("Cloudinary image deletion error:", err);
        }
    }
}

if (!process.env.MONGO_URL) {
    throw new Error("MONGO_URL is missing in .env file");
}

if (!process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET is missing in .env file");
}

// ===============================
// AUTHORIZATION MIDDLEWARE
// ===============================

const isLoggedIn = (req, res, next) => {

    if (!req.isAuthenticated()) {
        req.flash("error", "Please login first.");
        return res.redirect("/login");
    }

    next();
};

const isHostOrAdmin = (req, res, next) => {

    if (
        req.user.role !== "admin" &&
        req.user.isHost !== true
    ) {
        req.flash("error", "Please become a Host to manage properties.");
        return res.redirect("/");
    }

    next();
};

const isOwnerOrAdmin = async (req, res, next) => {

    try {

        const listing = await Listing.findById(req.params.id);

        if (!listing) {
            req.flash("error", "Listing not found.");
            return res.redirect("/listings");
        }

        const isAdmin = req.user.role === "admin";

        const isOwner = listing.owner &&
            listing.owner.equals(req.user._id);

        if (!isAdmin && !isOwner) {
            req.flash("error", "You do not have permission to manage this property.");
            return res.redirect(`/listing/${listing._id}`);
        }

        req.listing = listing;

        next();

    } catch (err) {
        next(err);
    }
};

// ===============================
// USER AUTHENTICATION ROUTES
// ===============================

app.get("/signup", (req, res) => {
    res.render("users/signup.ejs");
});

app.post("/signup", async (req, res, next) => {

    try {

        const { username, email, password } = req.body;

        if (
            !username ||
            username.trim().length < 3 ||
            !email ||
            !password ||
            password.length < 6
        ) {
            req.flash("error", "Please enter valid registration details.");
            return res.redirect("/signup");
        }

        const newUser = new User({
            username: username.trim(),
            email: email.trim()
        });

        const registeredUser = await User.register(newUser, password);

        req.login(registeredUser, (err) => {

            if (err) return next(err);

            req.flash("success", "Welcome to Wanderlust! Your account has been created.");

            res.redirect("/");
        });

    } catch (err) {

        console.error("Registration error:", err);

        req.flash("error", "Username or email may already exist. Please try again.");

        res.redirect("/signup");
    }
});

app.get("/login", (req, res) => {
    res.render("users/login.ejs");
});

app.post(
    "/login",
    passport.authenticate("local", {
        failureRedirect: "/login",
        failureFlash: true
    }),
    (req, res) => {

        req.flash("success", "Welcome back!");

        res.redirect("/");
    }
);

app.post("/logout", (req, res, next) => {

    req.logout((err) => {

        if (err) return next(err);

        req.flash("success", "You have logged out successfully.");

        res.redirect("/");
    });
});

// ===============================
// BECOME A HOST
// ===============================

app.post("/become-host", isLoggedIn, async (req, res, next) => {

    try {

        if (req.user.role === "admin") {
            req.flash("error", "Admin accounts already have property management access.");
            return res.redirect("/");
        }

        if (req.user.isHost) {
            req.flash("success", "You are already a Host.");
            return res.redirect("/");
        }

        req.user.isHost = true;

        await req.user.save();

        req.flash("success", "Congratulations! You are now a Host.");

        res.redirect("/");

    } catch (err) {
        next(err);
    }
});

// ===============================
// HOST DASHBOARD
// ===============================

app.get("/host/dashboard", isLoggedIn, isHostOrAdmin, async (req, res, next) => {

    try {

        const myListings = await Listing.find({
            owner: req.user._id,
            isDeleted: { $ne: true }
        }).sort({ createdAt: -1 });

        res.render("host/dashboard.ejs", { myListings });

    } catch (err) {
        next(err);
    }
});

// ===============================
// HOMEPAGE
// ===============================

app.get("/", async (req, res, next) => {

    try {

        const featuredListings = await Listing.find({
            isDeleted: { $ne: true }
        })
        .sort({ _id: -1 })
        .limit(3);

        res.render("home.ejs", { featuredListings });

    } catch (err) {
        next(err);
    }
});

// ===============================
// ALL LISTINGS WITH SEARCH AND FILTERS
// ===============================

app.get(["/listing", "/listings"], async (req, res, next) => {

    try {

        const {
            location,
            country,
            category,
            minPrice,
            maxPrice,
            sort
        } = req.query;

        const filter = {
            isDeleted: { $ne: true }
        };

        if (location && location.trim() !== "") {

            const escapedLocation = location.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

            filter.location = {
                $regex: escapedLocation,
                $options: "i"
            };
        }

        if (country && country.trim() !== "") {

            const escapedCountry = country.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

            filter.country = {
                $regex: escapedCountry,
                $options: "i"
            };
        }

        if (category && category.trim() !== "") {
            filter.category = category.trim();
        }

        if (
            minPrice !== undefined &&
            minPrice !== "" &&
            Number.isFinite(Number(minPrice)) &&
            Number(minPrice) >= 0
        ) {
            filter.price = {
                ...filter.price,
                $gte: Number(minPrice)
            };
        }

        if (
            maxPrice !== undefined &&
            maxPrice !== "" &&
            Number.isFinite(Number(maxPrice)) &&
            Number(maxPrice) >= 0
        ) {
            filter.price = {
                ...filter.price,
                $lte: Number(maxPrice)
            };
        }

        let sortOption = { createdAt: -1 };

        if (sort === "low-to-high") {
            sortOption = { price: 1 };
        } else if (sort === "high-to-low") {
            sortOption = { price: -1 };
        }

        const allListing = await Listing.find(filter).sort(sortOption);

        res.render("listing/index.ejs", {
            allListing,
            location: location || "",
            country: country || "",
            category: category || "",
            minPrice: minPrice || "",
            maxPrice: maxPrice || "",
            sort: sort || "newest"
        });

    } catch (err) {
        next(err);
    }
});

// ===============================
// NEW - CREATE LISTING FORM
// ===============================

app.get(
    "/listing/new",
    isLoggedIn,
    isHostOrAdmin,
    (req, res) => {
        res.render("listing/new.ejs");
    }
);

// ===============================
// CREATE - ADD LISTING WITH CLOUDINARY
// ===============================

app.post(
    "/listing",
    isLoggedIn,
    isHostOrAdmin,
    uploadListingImage,
    async (req, res, next) => {

        try {

            const listingData = getListingData(req.body);

            const error = validateListing(listingData);

            if (error) {
                return res.redirect(
                    "/listing/new?error=" + encodeURIComponent(error)
                );
            }

            if (!req.file) {
                req.flash("error", "Please upload a property image.");
                return res.redirect("/listing/new");
            }

            listingData.image = {
                filename: req.file.filename,
                url: req.file.path
            };

            listingData.owner = req.user._id;

            await Listing.create(listingData);

            res.redirect(
                "/listings?success=" +
                encodeURIComponent("Listing added successfully!")
            );

        } catch (err) {
            next(err);
        }
    }
);

// ===============================
// EDIT - EDIT LISTING FORM
// ===============================

app.get(
    "/listing/:id/edit",
    isLoggedIn,
    isOwnerOrAdmin,
    async (req, res) => {

        res.render("listing/edit.ejs", {
            listing: req.listing
        });
    }
);

// ===============================
// UPDATE - UPDATE LISTING WITH IMAGE REPLACEMENT
// ===============================

app.put(
    "/listing/:id",
    isLoggedIn,
    isOwnerOrAdmin,
    uploadListingImage,
    async (req, res, next) => {

        try {

            const listingData = getListingData(req.body);

            const error = validateListing(listingData);

            if (error) {
                return res.redirect(
                    `/listing/${req.params.id}/edit?error=` +
                    encodeURIComponent(error)
                );
            }

            const listing = req.listing;

            let oldImagePublicId = null;

            // Replace image only if a new image was uploaded
            if (req.file) {

                oldImagePublicId = listing.image?.filename;

                listingData.image = {
                    filename: req.file.filename,
                    url: req.file.path
                };
            }

            Object.assign(listing, listingData);

            await listing.save();

            // Delete old image after successful database update
            if (req.file && oldImagePublicId) {
                await deleteCloudinaryImage(oldImagePublicId);
            }

            res.redirect(
                `/listing/${req.params.id}?success=` +
                encodeURIComponent("Listing updated successfully!")
            );

        } catch (err) {
            next(err);
        }
    }
);

// ===============================
// SHOW - SINGLE LISTING
// ===============================

app.get("/listing/:id", async (req, res, next) => {

    try {

        const listing = await Listing.findOne({
            _id: req.params.id,
            isDeleted: { $ne: true }
        }).populate("owner", "username");

        if (!listing) {
            req.flash("error", "Property not found.");
            return res.redirect("/listings");
        }

        const reviews = await Review.find({
            listing: listing._id
        })
        .populate("author", "username")
        .sort({ createdAt: -1 });

        res.render("listing/show.ejs", {
            listing,
            reviews
        });

    } catch (err) {
        next(err);
    }
});

// ===============================
// DELETE - DELETE LISTING
// ===============================

app.delete(
    "/listing/:id",
    isLoggedIn,
    isOwnerOrAdmin,
    async (req, res, next) => {

        try {

            const deletedListing = req.listing;

            const imagePublicId = deletedListing.image?.filename;

            await deletedListing.deleteOne();

            if (imagePublicId) {
                await deleteCloudinaryImage(imagePublicId);
            }

            res.redirect(
                "/listings?success=" +
                encodeURIComponent("Listing deleted successfully!")
            );

        } catch (err) {
            next(err);
        }
    }
);

// ===============================
// CREATE BOOKING
// ===============================

app.post("/listing/:id/book", isLoggedIn, async (req, res, next) => {

    try {

        const { checkIn, checkOut, guests } = req.body;

        const listing = await Listing.findById(req.params.id);

        if (!listing || listing.isDeleted === true) {
            req.flash("error", "Property not found.");
            return res.redirect("/listings");
        }

        if (!listing.owner) {
            req.flash("error", "This property does not have a registered Host yet.");
            return res.redirect(`/listing/${listing._id}`);
        }

        if (listing.owner.equals(req.user._id)) {
            req.flash("error", "You cannot book your own property.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const datePattern = /^\d{4}-\d{2}-\d{2}$/;

        if (
            !datePattern.test(checkIn || "") ||
            !datePattern.test(checkOut || "")
        ) {
            req.flash("error", "Please select valid booking dates.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const startDate = new Date(checkIn + "T00:00:00.000Z");
        const endDate = new Date(checkOut + "T00:00:00.000Z");

        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);

        if (
            startDate.toISOString().slice(0, 10) !== checkIn ||
            endDate.toISOString().slice(0, 10) !== checkOut
        ) {
            req.flash("error", "Invalid calendar date.");
            return res.redirect(`/listing/${listing._id}`);
        }

        if (startDate < today || endDate <= startDate) {
            req.flash("error", "Please select valid future check-in and check-out dates.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const guestCount = Number(guests);

        if (
            !Number.isInteger(guestCount) ||
            guestCount < 1 ||
            guestCount > 20
        ) {
            req.flash("error", "Number of guests must be between 1 and 20.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const existingBooking = await Booking.findOne({
            listing: listing._id,
            status: "Accepted",
            checkIn: { $lt: endDate },
            checkOut: { $gt: startDate }
        });

        if (existingBooking) {
            req.flash("error", "This property is already booked for the selected dates.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const numberOfNights = Math.round(
            (endDate - startDate) / (1000 * 60 * 60 * 24)
        );

        const totalPrice = numberOfNights * listing.price;

        const newBooking = new Booking({
            listing: listing._id,
            guest: req.user._id,
            host: listing.owner,
            checkIn: startDate,
            checkOut: endDate,
            guests: guestCount,
            totalPrice,
            status: "Pending"
        });

        await newBooking.save();

        req.flash("success", "Booking request submitted successfully!");

        res.redirect(`/listing/${listing._id}`);

    } catch (err) {
        next(err);
    }
});

// ===============================
// GUEST - MY BOOKINGS
// ===============================

app.get("/my-bookings", isLoggedIn, async (req, res, next) => {

    try {

        const myBookings = await Booking.find({
            guest: req.user._id
        })
        .populate("listing")
        .populate("host", "username")
        .sort({ createdAt: -1 });

        res.render("booking/myBookings.ejs", { myBookings });

    } catch (err) {
        next(err);
    }
});

// ===============================
// HOST - VIEW BOOKING REQUESTS
// ===============================

app.get("/host/bookings", isLoggedIn, isHostOrAdmin, async (req, res, next) => {

    try {

        const hostBookings = await Booking.find({
            host: req.user._id
        })
        .populate("listing")
        .populate("guest", "username email")
        .sort({ createdAt: -1 });

        res.render("host/bookings.ejs", { hostBookings });

    } catch (err) {
        next(err);
    }
});

// ===============================
// HOST - ACCEPT OR REJECT BOOKING
// ===============================

app.post(
    "/host/bookings/:id/status",
    isLoggedIn,
    isHostOrAdmin,
    async (req, res, next) => {

        try {

            const { status } = req.body;

            if (!["Accepted", "Rejected"].includes(status)) {
                req.flash("error", "Invalid booking status.");
                return res.redirect("/host/bookings");
            }

            const booking = await Booking.findOne({
                _id: req.params.id,
                host: req.user._id
            });

            if (!booking) {
                req.flash("error", "Booking not found or access denied.");
                return res.redirect("/host/bookings");
            }

            if (booking.status !== "Pending") {
                req.flash("error", "Only pending bookings can be updated.");
                return res.redirect("/host/bookings");
            }

            if (status === "Accepted") {

                const conflictingBooking = await Booking.findOne({
                    _id: { $ne: booking._id },
                    listing: booking.listing,
                    status: "Accepted",
                    checkIn: { $lt: booking.checkOut },
                    checkOut: { $gt: booking.checkIn }
                });

                if (conflictingBooking) {
                    req.flash("error", "These dates are already booked. You cannot accept this request.");
                    return res.redirect("/host/bookings");
                }
            }

            booking.status = status;

            await booking.save();

            req.flash(
                "success",
                status === "Accepted"
                    ? "Booking accepted successfully!"
                    : "Booking rejected successfully!"
            );

            res.redirect("/host/bookings");

        } catch (err) {
            next(err);
        }
    }
);

// ===============================
// GUEST - CANCEL BOOKING
// ===============================

app.post(
    "/my-bookings/:id/cancel",
    isLoggedIn,
    async (req, res, next) => {

        try {

            const booking = await Booking.findOne({
                _id: req.params.id,
                guest: req.user._id
            });

            if (!booking) {
                req.flash("error", "Booking not found.");
                return res.redirect("/my-bookings");
            }

            if (!["Pending", "Accepted"].includes(booking.status)) {
                req.flash("error", "This booking cannot be cancelled.");
                return res.redirect("/my-bookings");
            }

            if (booking.checkIn <= new Date()) {
                req.flash("error", "Bookings cannot be cancelled after check-in.");
                return res.redirect("/my-bookings");
            }

            booking.status = "Cancelled";

            await booking.save();

            req.flash("success", "Your booking has been cancelled successfully!");

            res.redirect("/my-bookings");

        } catch (err) {
            next(err);
        }
    }
);

// ===============================
// ADMIN DASHBOARD
// ===============================

app.get("/admin/dashboard", isLoggedIn, async (req, res, next) => {

    try {

        if (req.user.role !== "admin") {
            req.flash("error", "Access denied. Admin only.");
            return res.redirect("/");
        }

        const totalUsers = await User.countDocuments({ role: "user" });
        const totalHosts = await User.countDocuments({ role: "user", isHost: true });
        const totalListings = await Listing.countDocuments();
        const totalBookings = await Booking.countDocuments();

        res.render("admin/dashboard.ejs", {
            totalUsers,
            totalHosts,
            totalListings,
            totalBookings
        });

    } catch (err) {
        next(err);
    }
});

// ===============================
// ADMIN - MANAGE USERS
// ===============================

app.get("/admin/users", isLoggedIn, async (req, res, next) => {

    try {

        if (req.user.role !== "admin") {
            req.flash("error", "Access denied. Admin only.");
            return res.redirect("/");
        }

        const allUsers = await User.find({ role: "user" })
            .sort({ createdAt: -1 });

        res.render("admin/users.ejs", { allUsers });

    } catch (err) {
        next(err);
    }
});

// ===============================
// ADMIN - MANAGE ALL PROPERTIES
// ===============================

app.get("/admin/listings", isLoggedIn, async (req, res, next) => {

    try {

        if (req.user.role !== "admin") {
            req.flash("error", "Access denied. Admin only.");
            return res.redirect("/");
        }

        const allListings = await Listing.find({})
            .populate("owner", "username email")
            .sort({ createdAt: -1 });

        res.render("admin/listings.ejs", { allListings });

    } catch (err) {
        next(err);
    }
});

// ===============================
// ADMIN - MANAGE ALL BOOKINGS
// ===============================

app.get("/admin/bookings", isLoggedIn, async (req, res, next) => {

    try {

        if (req.user.role !== "admin") {
            req.flash("error", "Access denied. Admin only.");
            return res.redirect("/");
        }

        const allBookings = await Booking.find({})
            .populate("listing", "title location")
            .populate("guest", "username email")
            .populate("host", "username email")
            .sort({ createdAt: -1 });

        res.render("admin/bookings.ejs", { allBookings });

    } catch (err) {
        next(err);
    }
});

// ===============================
// SUBMIT PROPERTY REVIEW
// ===============================

app.post("/listing/:id/reviews", isLoggedIn, async (req, res, next) => {

    try {

        const listing = await Listing.findById(req.params.id);

        if (!listing || listing.isDeleted === true) {
            req.flash("error", "Property not found.");
            return res.redirect("/listings");
        }

        if (listing.owner && listing.owner.equals(req.user._id)) {
            req.flash("error", "Hosts cannot review their own properties.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const rating = Number(req.body.rating);
        const comment = (req.body.comment || "").trim();

        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            req.flash("error", "Please select a rating between 1 and 5.");
            return res.redirect(`/listing/${listing._id}`);
        }

        if (comment.length < 5 || comment.length > 1000) {
            req.flash("error", "Review must contain 5 to 1000 characters.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const eligibleBooking = await Booking.findOne({
            listing: listing._id,
            guest: req.user._id,
            status: "Accepted",
            checkOut: { $lte: new Date() }
        });

        if (!eligibleBooking) {
            req.flash("error", "You can review only after completing an accepted booking.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const existingReview = await Review.findOne({
            listing: listing._id,
            author: req.user._id
        });

        if (existingReview) {
            req.flash("error", "You have already reviewed this property.");
            return res.redirect(`/listing/${listing._id}`);
        }

        const newReview = new Review({
            listing: listing._id,
            author: req.user._id,
            rating,
            comment
        });

        await newReview.save();

        req.flash("success", "Your review has been submitted successfully!");

        res.redirect(`/listing/${listing._id}`);

    } catch (err) {

        if (err.code === 11000) {
            req.flash("error", "You have already reviewed this property.");
            return res.redirect(`/listing/${req.params.id}`);
        }

        next(err);
    }
});


// ===============================
// EDIT PROPERTY REVIEW
// ===============================

app.put(
    "/listing/:id/reviews/:reviewId",
    isLoggedIn,
    async (req, res, next) => {

        try {

            const { id, reviewId } = req.params;

            const listing = await Listing.findById(id);

            if (!listing || listing.isDeleted === true) {
                req.flash("error", "Property not found.");
                return res.redirect("/listings");
            }

            const review = await Review.findOne({
                _id: reviewId,
                listing: id,
                author: req.user._id
            });

            if (!review) {
                req.flash("error", "Review not found or you cannot edit this review.");
                return res.redirect(`/listing/${id}`);
            }

            const rating = Number(req.body.rating);
            const comment = (req.body.comment || "").trim();

            if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
                req.flash("error", "Please select a rating between 1 and 5.");
                return res.redirect(`/listing/${id}`);
            }

            if (comment.length < 5 || comment.length > 1000) {
                req.flash("error", "Review must contain 5 to 1000 characters.");
                return res.redirect(`/listing/${id}`);
            }

            review.rating = rating;
            review.comment = comment;

            await review.save();

            req.flash("success", "Your review has been updated successfully!");

            res.redirect(`/listing/${id}`);

        } catch (err) {
            next(err);
        }
    }
);


// ===============================
// DELETE PROPERTY REVIEW
// ===============================

app.delete(
    "/listing/:id/reviews/:reviewId",
    isLoggedIn,
    async (req, res, next) => {

        try {

            const { id, reviewId } = req.params;

            const listing = await Listing.findById(id);

            if (!listing) {
                req.flash("error", "Property not found.");
                return res.redirect("/listings");
            }

            const deletedReview = await Review.findOneAndDelete({
                _id: reviewId,
                listing: id,
                author: req.user._id
            });

            if (!deletedReview) {
                req.flash("error", "Review not found or you cannot delete this review.");
                return res.redirect(`/listing/${id}`);
            }

            req.flash("success", "Your review has been deleted successfully!");

            res.redirect(`/listing/${id}`);

        } catch (err) {
            next(err);
        }
    }
);



// ===============================
// WISHLIST ROUTES
// ===============================

// ADD OR REMOVE PROPERTY FROM WISHLIST

app.post("/listing/:id/wishlist", isLoggedIn, async (req, res, next) => {

    try {

        const listing = await Listing.findById(req.params.id);

        if (!listing || listing.isDeleted === true) {
            req.flash("error", "Property not found.");
            return res.redirect("/listings");
        }

        const user = await User.findById(req.user._id);

        if (!user) {
            req.flash("error", "User not found.");
            return res.redirect("/listings");
        }

        if (!user.wishlist) {
            user.wishlist = [];
        }

        const alreadySaved = user.wishlist.some(
            id => id.toString() === listing._id.toString()
        );

        if (alreadySaved) {

            user.wishlist = user.wishlist.filter(
                id => id.toString() !== listing._id.toString()
            );

            req.flash("success", "Property removed from wishlist.");

        } else {

            user.wishlist.push(listing._id);

            req.flash("success", "Property added to wishlist.");
        }

        await user.save();

        res.redirect(req.get("Referer") || "/listings");

    } catch (err) {
        next(err);
    }
});

// VIEW MY WISHLIST

app.get("/my-wishlist", isLoggedIn, async (req, res, next) => {

    try {

        const user = await User.findById(req.user._id)
            .populate("wishlist");

        const wishlist = (user?.wishlist || []).filter(
            listing => listing && listing.isDeleted !== true
        );

        res.render("listing/wishlist.ejs", { wishlist });

    } catch (err) {
        next(err);
    }
});

// ===============================
// 404 ERROR
// ===============================

app.use((req, res) => {

    res.status(404).render("error.ejs", {
        message: "Page not found."
    });
});

// ===============================
// GENERAL ERROR HANDLER
// ===============================

app.use((err, req, res, next) => {

    console.error(err);

    res.status(500).render("error.ejs", {
        message: "Something went wrong. Please try again."
    });
});

// ===============================
// START SERVER
// ===============================

mongoose.connect(mongoURI)

    .then(() => {

        console.log("Connected to MongoDB");

        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });

    })

    .catch((err) => {
        console.error("MongoDB connection error:", err);
    });
