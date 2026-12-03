import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { supabase, initSupabase } from '@/lib/supabase';
import { apiJson } from "@/lib/api";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Card, 
  CardContent, 
  CardDescription, 
  CardFooter, 
  CardHeader, 
  CardTitle 
} from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";
import { UserCircle, Upload, Loader2, ShieldAlert, CheckCircle, UserRoundX } from "lucide-react";
import { SettingsLayout } from "@/components/layouts/SettingsLayout";
import { Link } from "wouter";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

// Schema for profile form
const profileFormSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
  email: z.string().email("Please enter a valid email address"),
  fullName: z.string().optional(),
  bio: z.string().max(250, "Bio cannot exceed 250 characters").optional(),
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().optional(),
  confirmPassword: z.string().optional(),
}).refine((data) => {
  if (data.newPassword && data.newPassword !== data.confirmPassword) {
    return false;
  }
  return true;
}, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

// Schema for profile visibility settings
const visibilitySchema = z.object({
  displayMode: z.enum(["username", "anonymous"]),
});

type ProfileFormValues = z.infer<typeof profileFormSchema>;
type VisibilityValues = z.infer<typeof visibilitySchema>;

export default function ProfileSettingsPage() {
  const { user, checkAuth, isAuthenticated, isAuthReady, logout } = useAuth();
  const [, navigate] = useLocation();
  const { toast: showToast } = useToast();
  const [activeTab, setActiveTab] = useState("personal");
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(user?.avatar || null);
  
  // Form for personal information
  const profileForm = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      username: user?.username || "",
      email: user?.email || "",
      fullName: user?.fullName || "",
      bio: user?.bio || "",
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  // Form for visibility settings
  const visibilityForm = useForm<VisibilityValues>({
    resolver: zodResolver(visibilitySchema),
    defaultValues: {
      displayMode: ((user as any)?.metadata?.displayMode === "anonymous" ? "anonymous" : "username"),
    },
  });

  // Handle avatar file selection
  const handleAvatarChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    
    // Basic validation
    if (!file.type.startsWith("image/")) {
      showToast({
        title: "Invalid file type",
        description: "Please select an image file (JPEG, PNG, etc.)",
        variant: "destructive",
      });
      return;
    }
    
    if (file.size > 5 * 1024 * 1024) { // 5MB limit
      showToast({
        title: "File too large",
        description: "Avatar image must be less than 5MB",
        variant: "destructive",
      });
      return;
    }
    
    // Shrink to a 256px square JPEG (a few dozen KB) so it saves quickly with the profile.
    setIsUploadingAvatar(true);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const side = Math.min(img.width, img.height);
        ctx?.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        setAvatarPreview(canvas.toDataURL("image/jpeg", 0.85));
        setIsUploadingAvatar(false);
        showToast({
          title: "New picture ready",
          description: "Press Save changes to keep it.",
        });
      };
      img.onerror = () => {
        setIsUploadingAvatar(false);
        showToast({ title: "Couldn't read that picture", description: "Try a different image.", variant: "destructive" });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const onProfileSubmit = async (data: ProfileFormValues) => {
    try {
      // Prepare profile payload
      const payload = {
        username: data.username,
        fullName: data.fullName,
        bio: data.bio,
        avatar: avatarPreview || undefined,
      };

      // Update profile fields using resilient API helper (handles CSRF refresh/retry)
      await apiJson<any>('POST', '/api/auth/update-profile', payload);

      // If user provided a new password, change it using dedicated endpoint
      const newPwd = data.newPassword?.trim();
      const currentPwd = data.currentPassword?.trim();
      if (newPwd && currentPwd) {
        // Passwords are managed by Supabase Auth. Re-verify the current password
        // first so a hijacked session can't silently change it.
        await initSupabase();
        const { data: sessionData } = await supabase.auth.getSession();
        const email = sessionData?.session?.user?.email;
        if (!email) throw new Error('Please sign in again to change your password.');
        const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: currentPwd });
        if (verifyError) throw new Error('Your current password is incorrect.');
        const { error: updateError } = await supabase.auth.updateUser({ password: newPwd });
        if (updateError) throw new Error(updateError.message || 'Failed to change password.');
      }

      // Refresh auth state to reflect changes
      try { await checkAuth(); } catch {}

      // Success notification
      toast.success("Profile updated successfully", {
        description: "Your profile settings have been updated.",
      });

      // Clear password fields after successful update
      profileForm.setValue("currentPassword", "");
      profileForm.setValue("newPassword", "");
      profileForm.setValue("confirmPassword", "");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Please try again.";
      toast.error("Failed to update profile", {
        description: msg,
      });
    }
  };

  const onVisibilitySubmit = async (data: VisibilityValues) => {
    try {
      await apiJson<any>('POST', '/api/auth/update-profile', { metadata: { displayMode: data.displayMode } });
      try { await checkAuth(); } catch {}
      toast.success("Visibility settings updated", {
        description:
          data.displayMode === 'anonymous'
            ? 'New comments you post will show as "Anonymous".'
            : 'New comments you post will show your username.',
      });
    } catch (error) {
      toast.error("Failed to update visibility settings", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    }
  };

  const handleDeactivateAccount = async () => {
    setIsDeactivating(true);
    try {
      await apiJson<any>('DELETE', '/api/users/me');
      // The account is gone on the server; sign this device out and clear what it kept.
      try { await logout(); } catch {}
      try {
        Object.keys(localStorage)
          .filter((k) => /^(readingProgress_|bookmark|auth|continueReading)/i.test(k))
          .forEach((k) => localStorage.removeItem(k));
      } catch {}
      toast.success("Account deleted", {
        description: "Your account and its data have been permanently deleted.",
      });
      navigate("/", { replace: true });
    } catch (error) {
      toast.error("Couldn't delete your account", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
      setIsDeactivating(false);
    }
  };

  if (isAuthReady && !isAuthenticated) {
    return (
      <SettingsLayout title="Profile Settings" description="Manage your personal information and account preferences">
        <div className="p-6 text-center border rounded-md bg-muted/50">
          <ShieldAlert className="h-12 w-12 mx-auto text-muted-foreground mb-2" />
          <h3 className="text-lg font-medium mb-2">Authentication Required</h3>
          <p className="text-muted-foreground mb-4 max-w-md mx-auto">
            You must be logged in to manage your profile settings. Please sign in to continue.
          </p>
          <Link href="/auth">
            <Button className="mt-2">Log in to access profile settings</Button>
          </Link>
        </div>
      </SettingsLayout>
    );
  }
  return (
    <SettingsLayout title="Profile Settings">
      <Tabs defaultValue={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="mb-6 w-full md:w-auto">
          <TabsTrigger value="personal" className="flex items-center gap-2">
            <UserCircle className="h-4 w-4" />
            <span>Personal Info</span>
          </TabsTrigger>
          <TabsTrigger value="visibility" className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4" />
            <span>Visibility</span>
          </TabsTrigger>
        </TabsList>
        
        {/* Personal Info Tab */}
        <TabsContent value="personal" className="space-y-6 mt-4">
          <Card>
            <CardHeader className="pb-4">
              <CardTitle>Profile Picture</CardTitle>
              <CardDescription>
                Your profile picture will be shown on your profile and in comments
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex justify-center sm:justify-start">
                  <div className="relative">
                    <Avatar className="h-24 w-24">
                      <AvatarImage src={avatarPreview || undefined} alt={user?.username || "Avatar"} />
                      <AvatarFallback className="text-xl">
                        {user?.username?.charAt(0).toUpperCase() || "U"}
                      </AvatarFallback>
                      {isUploadingAvatar && (
                        <div className="absolute inset-0 bg-black/50 rounded-full flex items-center justify-center">
                          <Loader2 className="h-8 w-8 text-white animate-spin" />
                        </div>
                      )}
                    </Avatar>
                  </div>
                </div>
                <div className="flex-1 space-y-4">
                  <div>
                    <p className="text-sm text-muted-foreground pb-2">
                      Upload a photo for your profile. This helps readers and authors recognize you in the community.
                    </p>
                    <div className="flex flex-col xs:flex-row gap-2">
                      <Button 
                        type="button"
                        variant="outline"
                        size="sm"
                        className="relative"
                        disabled={isUploadingAvatar}
                      >
                        <Upload className="mr-2 h-4 w-4" />
                        <span>Upload New Picture</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="absolute inset-0 opacity-0 cursor-pointer"
                          onChange={handleAvatarChange}
                          disabled={isUploadingAvatar}
                        />
                      </Button>
                      {avatarPreview && (
                        <Button 
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setAvatarPreview(null)}
                          disabled={isUploadingAvatar}
                        >
                          Remove Photo
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Account Information</CardTitle>
              <CardDescription>
                Update your personal information and account details
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Form {...profileForm}>
                <form id="profile-form" onSubmit={profileForm.handleSubmit(onProfileSubmit)} className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField
                      control={profileForm.control}
                      name="fullName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Full Name</FormLabel>
                          <FormControl>
                            <Input placeholder="Enter your full name" {...field} value={field.value || ""} />
                          </FormControl>
                          <FormDescription>
                            Your name as it will appear on your profile page
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    
                    <FormField
                      control={profileForm.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Username</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormDescription>
                            Your unique identifier on the platform
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={profileForm.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input type="email" {...field} />
                        </FormControl>
                        <FormDescription>
                          Used for account notifications and recovery
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={profileForm.control}
                    name="bio"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Bio</FormLabel>
                        <FormControl>
                          <Textarea 
                            placeholder="Tell the community a little about yourself..." 
                            className="min-h-[120px] resize-y"
                            {...field}
                            value={field.value || ""}
                          />
                        </FormControl>
                        <FormDescription>
                          <span className={`${profileForm.watch("bio")?.length || 0 > 200 ? "text-destructive" : ""}`}>
                            {profileForm.watch("bio")?.length || 0}/250
                          </span> characters
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <Separator className="my-6" />
                  
                  <div>
                    <h3 className="text-lg font-semibold mb-4">Change Password</h3>
                    
                    <div className="space-y-4">
                      <FormField
                        control={profileForm.control}
                        name="currentPassword"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Current Password</FormLabel>
                            <FormControl>
                              <Input type="password" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FormField
                          control={profileForm.control}
                          name="newPassword"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>New Password</FormLabel>
                              <FormControl>
                                <Input type="password" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={profileForm.control}
                          name="confirmPassword"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Confirm New Password</FormLabel>
                              <FormControl>
                                <Input type="password" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>
                  </div>
                </form>
              </Form>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button 
                type="submit" 
                form="profile-form"
                disabled={profileForm.formState.isSubmitting}
                className="ml-auto"
              >
                {profileForm.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Changes
              </Button>
            </CardFooter>
          </Card>

          <Card className="border-destructive/30">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center text-destructive">
                <UserRoundX className="mr-2 h-5 w-5" />
                <span>Danger Zone</span>
              </CardTitle>
              <CardDescription>
                Actions here will permanently affect your account
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground mb-4">
                Deleting your account permanently removes it with your comments, bookmarks, reading history and likes.
                This action cannot be undone.
              </p>
              
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" size="sm">
                    Delete account
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This action cannot be undone. This will permanently delete your account
                      and remove all your data from our servers.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={handleDeactivateAccount}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      disabled={isDeactivating}
                    >
                      {isDeactivating ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Deleting...
                        </>
                      ) : (
                        "Yes, delete my account"
                      )}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* Visibility Settings Tab */}
        <TabsContent value="visibility" className="space-y-6 mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Profile Visibility</CardTitle>
              <CardDescription>
                Control who can see your profile and activity
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Form {...visibilityForm}>
                <form id="visibility-form" onSubmit={visibilityForm.handleSubmit(onVisibilitySubmit)} className="space-y-6">
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <h3 className="text-sm font-medium">Identity Display</h3>
                      <FormField
                        control={visibilityForm.control}
                        name="displayMode"
                        render={({ field }) => (
                          <FormItem className="space-y-2">
                            <FormControl>
                              <RadioGroup
                                onValueChange={field.onChange}
                                defaultValue={field.value}
                                className="mt-2 flex flex-col space-y-3"
                              >
                                <div className="flex items-start space-x-3 bg-muted/40 rounded-md p-3">
                                  <RadioGroupItem value="username" id="display-username" className="mt-1" />
                                  <div className="space-y-1.5">
                                    <Label htmlFor="display-username" className="font-medium">
                                      Display Username
                                    </Label>
                                    <p className="text-sm text-muted-foreground leading-snug">
                                      Your username will be displayed with your comments and interactions.
                                      People can find and follow your contributions.
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-start space-x-3 bg-muted/40 rounded-md p-3">
                                  <RadioGroupItem value="anonymous" id="remain-anonymous" className="mt-1" />
                                  <div className="space-y-1.5">
                                    <Label htmlFor="remain-anonymous" className="font-medium">
                                      Remain Anonymous
                                    </Label>
                                    <p className="text-sm text-muted-foreground leading-snug">
                                      Your activity will be posted anonymously without revealing your identity.
                                      Comments will show as "Anonymous Reader".
                                    </p>
                                  </div>
                                </div>
                              </RadioGroup>
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                  </div>
                </form>
              </Form>
            </CardContent>
            <CardFooter className="border-t px-6 py-4 flex justify-between">
              <Button
                type="submit"
                form="visibility-form"
                disabled={visibilityForm.formState.isSubmitting}
                className="flex items-center"
              >
                {visibilityForm.formState.isSubmitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle className="mr-2 h-4 w-4" />
                )}
                <span>Save Visibility Settings</span>
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>
      </Tabs>
    </SettingsLayout>
  );
}
